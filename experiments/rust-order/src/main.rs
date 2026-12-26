use axum::{extract::State, http::StatusCode, routing::post, Json, Router};
use deadpool_postgres::{Manager, Pool};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, net::SocketAddr, str::FromStr};
use tokio_postgres::NoTls;
use url::Url;
use uuid::Uuid;

// Experimental fixed one-item QR repository slice ONLY. No auth or service-layer validation.
// The listener and database are restricted to a disposable loopback test environment.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    restaurant_id: String,
    session_id: String,
    table_id: String,
    menu_item_id: String,
    key: String,
}

async fn place(State(pool): State<Pool>, Json(input): Json<Input>) -> (StatusCode, Json<Value>) {
    match run(&pool, &input).await {
        Ok((round, kot, id)) => (StatusCode::OK, Json(json!({"roundNumber":round,"kotNumber":kot,"id":id}))),
        Err(error) => {
            let code = error.code().map(|v| v.code()).unwrap_or("UNKNOWN");
            let result = match code { "23505" => "duplicate", "23503" => "foreign_key", _ => "rejected" };
            (StatusCode::CONFLICT, Json(json!({"error":result})))
        }
    }
}

async fn run(pool: &Pool, input: &Input) -> Result<(i32, i32, String), tokio_postgres::Error> {
    // Avoid dependency on pool error conversions; connection availability is ensured by the harness.
    let mut client = pool.get().await.expect("local experimental database connection");
    let tx = client.transaction().await?;
    let active = tx.query_opt(
        "SELECT s.id FROM \"TableSession\" s JOIN \"Table\" t ON t.id=s.\"tableId\" WHERE s.id=$1 AND s.status IN ('ACTIVE','BILL_REQUESTED') AND t.\"isActive\"=true FOR UPDATE OF t,s",
        &[&input.session_id],
    ).await?;
    if active.is_none() {
        // Deliberately return a SQL error to roll back without creating any rows.
        tx.query_one("SELECT 1/0", &[]).await?;
        unreachable!();
    }
    let round: i32 = tx.query_one("SELECT COALESCE(MAX(\"roundNumber\"),0)+1 FROM \"Order\" WHERE \"sessionId\"=$1", &[&input.session_id]).await?.get(0);
    let kot: i32 = tx.query_one("UPDATE \"Restaurant\" SET \"kotSeq\"=\"kotSeq\"+1, \"updatedAt\"=NOW() WHERE id=$1 RETURNING \"kotSeq\"", &[&input.restaurant_id]).await?.get(0);
    let id = Uuid::new_v4().to_string();
    let item_id = Uuid::new_v4().to_string();
    tx.execute("INSERT INTO \"Order\" (id,\"sessionId\",\"restaurantId\",type,source,status,\"roundNumber\",\"kotNumber\",\"clientIdempotencyKey\",subtotal,\"taxAmount\",\"cgstAmount\",\"sgstAmount\",\"totalAmount\",\"orderedByName\",\"updatedAt\") VALUES ($1,$2,$3,'DINE_IN','QR_GUEST','RECEIVED',$4,$5,$6,200,10,5,5,210,'Guest',NOW())",
        &[&id,&input.session_id,&input.restaurant_id,&round,&kot,&input.key]).await?;
    tx.execute("INSERT INTO \"OrderItem\" (id,\"orderId\",\"menuItemId\",name,quantity,\"unitPrice\",\"totalPrice\",\"selectedModifiers\") VALUES ($1,$2,$3,'Synthetic dish',2,100,200,to_jsonb('[]'::text))",
        &[&item_id,&id,&input.menu_item_id]).await?;
    let payload: String = tx.query_one(
        "SELECT COALESCE(json_agg(json_build_object('rawMaterialId', r.\"rawMaterialId\", 'deltaQty', -2 * r.\"qtyPerServing\")), '[]'::json)::text FROM menu_item_recipes r JOIN \"MenuItem\" i ON i.id=r.\"menuItemId\" JOIN \"MenuCategory\" c ON c.id=i.\"categoryId\" JOIN \"Menu\" m ON m.id=c.\"menuId\" JOIN raw_materials rm ON rm.id=r.\"rawMaterialId\" WHERE r.\"menuItemId\"=$1 AND m.\"restaurantId\"=$2 AND rm.\"restaurantId\"=$2",
        &[&input.menu_item_id,&input.restaurant_id],
    ).await?.get(0);
    let op_id = Uuid::new_v4().to_string();
    let op_key = format!("{}:DEDUCT", id);
    tx.execute("INSERT INTO inventory_operations (id,\"idempotencyKey\",\"orderId\",\"restaurantId\",operation,payload,\"updatedAt\") VALUES ($1,$2,$3,$4,'DEDUCT',($5::text)::jsonb,NOW())",
        &[&op_id,&op_key,&id,&input.restaurant_id,&payload]).await?;
    tx.execute("UPDATE \"Table\" SET status='ORDER_PENDING', \"updatedAt\"=NOW() WHERE id=$1", &[&input.table_id]).await?;
    tx.commit().await?;
    Ok((round,kot,id))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::var("ALLOW_RUST_ORDER_CANDIDATE").as_deref() != Ok("true") { return Err("experiment disabled".into()); }
    let raw = env::var("DATABASE_URL")?;
    let url = Url::parse(&raw)?;
    if !["postgres","postgresql"].contains(&url.scheme()) ||
       !["127.0.0.1","localhost","::1"].contains(&url.host_str().unwrap_or("")) ||
       url.path() != "/foodmart_rust_order_candidate_ci" || url.query().is_some() {
        return Err("local disposable benchmark database required".into());
    }
    let config = tokio_postgres::Config::from_str(&raw)?;
    let pool = Pool::builder(Manager::new(config, NoTls)).max_size(8).build()?;
    let app = Router::new().route("/order", post(place)).with_state(pool);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127,0,0,1], 3102))).await?;
    println!("isolated order candidate listening on 127.0.0.1:3102");
    axum::serve(listener, app).await?;
    Ok(())
}
