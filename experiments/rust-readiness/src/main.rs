use axum::{extract::{Path, State}, http::StatusCode, routing::get, Json, Router};
use deadpool_postgres::{Manager, Pool};
use serde::Serialize;
use serde_json::{json, Value};
use std::{env, net::SocketAddr, str::FromStr};
use tokio_postgres::{NoTls, Row};
use url::Url;

// Copied from onboarding.read-model.ts. Kept fixed; the restaurant ID is bound.
const READINESS_SQL: &str = r#"
SELECT r."setupCompleted" AS "defaultsSaved", r."allowDineIn", r."allowTakeaway",
       r."allowReservations", r."qrOrderingPaused",
       (r."securityMode" = 'PREPAID_FIRST') AS "prepaidRequired",
       (r."onlinePayEnabled" AND COALESCE(r."razorpayKeyId", '') <> ''
        AND COALESCE(r."razorpaySecretEnc", '') <> ''
        AND COALESCE(r."razorpayWebhookSecretEnc", '') <> '') AS "gatewayConfigured",
       (SELECT COUNT(*)::int FROM "Branch" b WHERE b."restaurantId" = r.id AND b."isActive") AS "activeBranches",
       (SELECT COUNT(*)::int FROM "MenuItem" i
         JOIN "MenuCategory" c ON c.id = i."categoryId"
         JOIN "Menu" m ON m.id = c."menuId"
         LEFT JOIN "Branch" b ON b.id = m."branchId"
         WHERE m."restaurantId" = r.id AND m."isActive" AND c."isActive" AND i."isAvailable"
           AND (m."branchId" IS NULL OR (b."isActive" AND b."restaurantId" = r.id))) AS "availableMenuItems",
       (SELECT COUNT(*)::int FROM "Table" t JOIN "Floor" f ON f.id = t."floorId"
         JOIN "Branch" b ON b.id = f."branchId"
         WHERE b."restaurantId" = r.id AND b."isActive" AND t."isActive") AS "activeTables",
       (SELECT COUNT(*)::int FROM "Staff" s WHERE s."restaurantId" = r.id AND s."isActive") AS "activeStaff",
       (r."setupCompleted" AND EXISTS(SELECT 1 FROM "tax_configs" tc WHERE tc."restaurantId" = r.id)) AS "taxConfigured"
FROM "Restaurant" r WHERE r.id = $1"#;

#[derive(Clone, Debug)]
struct Facts {
    defaults_saved: bool, active_branches: i32, available_menu_items: i32,
    active_tables: i32, active_staff: i32, tax_configured: bool, allow_dine_in: bool,
    allow_takeaway: bool, allow_reservations: bool, qr_ordering_paused: bool,
    prepaid_required: bool, gateway_configured: bool,
}
impl From<Row> for Facts {
    fn from(row: Row) -> Self {
        Self {
            defaults_saved: row.get("defaultsSaved"), active_branches: row.get("activeBranches"),
            available_menu_items: row.get("availableMenuItems"), active_tables: row.get("activeTables"),
            active_staff: row.get("activeStaff"), tax_configured: row.get("taxConfigured"),
            allow_dine_in: row.get("allowDineIn"), allow_takeaway: row.get("allowTakeaway"),
            allow_reservations: row.get("allowReservations"), qr_ordering_paused: row.get("qrOrderingPaused"),
            prepaid_required: row.get("prepaidRequired"), gateway_configured: row.get("gatewayConfigured"),
        }
    }
}
#[derive(Serialize)]
struct Check { id: &'static str, label: &'static str, description: String, href: &'static str, state: &'static str }
fn check(id: &'static str, label: &'static str, description: String, href: &'static str, ready: bool, required: bool) -> Check {
    Check { id, label, description, href, state: if ready { "complete" } else if required { "required" } else { "optional" } }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Readiness { checks: Vec<Check>, remaining_required: usize, configured: bool }
fn readiness(f: Facts) -> Readiness {
    let checks = vec![
        check("defaults", "Business defaults", "Choose a business type, team permissions and ordering services.".into(), "/owner/onboarding", f.defaults_saved && (f.allow_dine_in || f.allow_takeaway) && (!f.allow_reservations || f.allow_dine_in), true),
        check("branches", "Outlet details", format!("{} active outlet(s).", f.active_branches), "/owner/setup", f.active_branches > 0, true),
        check("menu", "Menu and prices", format!("{} available item(s) in an active menu.", f.available_menu_items), "/owner/menu", f.available_menu_items > 0, true),
        check("tables", "Tables and QR cards", if f.allow_dine_in { format!("{} active table(s).", f.active_tables) } else { "Not required for takeaway-only service.".into() }, "/owner/setup", f.active_tables > 0, f.allow_dine_in),
        check("staff", "Staff access", format!("{} active staff account(s), including the owner.", f.active_staff), "/owner/staff", f.active_staff > 0, true),
        check("tax", "Billing and tax", "Review applicable taxes and invoice settings with your accountant.".into(), "/owner/settings", f.tax_configured, true),
        check("gateway", "Online payment configuration", "Cash and manually confirmed payments do not require an online gateway. Prepaid ordering does.".into(), "/owner/settings", f.gateway_configured, f.prepaid_required),
        check("qr", "QR ordering availability", if f.qr_ordering_paused { "QR ordering is paused. Review before live service." } else { "QR ordering is not paused." }.into(), "/owner", !f.qr_ordering_paused, f.allow_dine_in),
    ];
    let remaining_required = checks.iter().filter(|c| c.state == "required").count();
    Readiness { checks, remaining_required, configured: remaining_required == 0 }
}

async fn route(State(pool): State<Pool>, Path(id): Path<String>) -> (StatusCode, Json<Value>) {
    let client = match pool.get().await {
        Ok(client) => client,
        Err(_) => return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({"success":false,"message":"Database unavailable"}))),
    };
    match client.query_opt(READINESS_SQL, &[&id]).await {
        Ok(Some(row)) => (StatusCode::OK, Json(json!({"success":true,"data":readiness(row.into())}))),
        Ok(None) => (StatusCode::NOT_FOUND, Json(json!({"success":false,"message":"Restaurant not found"}))),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"success":false,"message":"Database query failed"}))),
    }
}
fn validate_database_url(value: &str) -> Result<(), &'static str> {
    let url = Url::parse(value).map_err(|_| "Invalid database URL")?;
    if !["postgres", "postgresql"].contains(&url.scheme()) ||
       !["localhost", "127.0.0.1", "[::1]", "::1"].contains(&url.host_str().unwrap_or("")) ||
       !url.path().trim_start_matches('/').starts_with("foodmart_rust_bench_") || url.query().is_some() {
        return Err("A local disposable foodmart_rust_bench_* PostgreSQL database is required");
    }
    Ok(())
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::var("ALLOW_RUST_BENCH").as_deref() != Ok("true") { return Err("Set ALLOW_RUST_BENCH=true for this local experiment".into()); }
    let db_url = env::var("DATABASE_URL")?;
    validate_database_url(&db_url)?;
    let config = tokio_postgres::Config::from_str(&db_url)?;
    let pool = Pool::builder(Manager::new(config, NoTls)).max_size(8).build()?;
    let port = env::var("PORT").unwrap_or_else(|_| "3101".into()).parse::<u16>()?;
    let app = Router::new().route("/readiness/:id", get(route)).with_state(pool);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await?;
    println!("Local readiness prototype listening on 127.0.0.1:{port}");
    axum::serve(listener, app).await?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn facts() -> Facts { Facts { defaults_saved:true, active_branches:1, available_menu_items:1, active_tables:0, active_staff:1, tax_configured:true, allow_dine_in:false, allow_takeaway:true, allow_reservations:false, qr_ordering_paused:true, prepaid_required:false, gateway_configured:false } }
    #[test]
    fn takeaway_optional_checks_and_reservation_invariant() {
        let mut f = facts();
        let out = readiness(f.clone());
        assert!(out.configured);
        assert_eq!(out.checks[3].state, "optional");
        assert_eq!(out.checks[6].state, "optional");
        assert_eq!(out.checks[7].state, "optional");
        f.allow_reservations = true;
        assert_eq!(readiness(f).checks[0].state, "required");
    }
    #[test]
    fn local_db_guard() {
        assert!(validate_database_url("postgresql://postgres@127.0.0.1/foodmart_rust_bench_a").is_ok());
        assert!(validate_database_url("postgresql://postgres@remote/foodmart_rust_bench_a").is_err());
        assert!(validate_database_url("postgresql://postgres@localhost/production").is_err());
    }
}
