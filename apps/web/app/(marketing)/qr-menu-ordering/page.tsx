import { SeoFeaturePage } from '../_components/SeoFeaturePage';
export default function QrMenuOrderingPage() {
  return <SeoFeaturePage config={{
    badge: 'QR menu ordering',
    h1: 'From table QR to kitchen order',
    subtitle: 'Give guests a browser-based menu and connect their orders with your restaurant team.',
    highlights: [
      { title: 'Menu on the table', detail: 'Guests scan a table QR to browse dishes and place an order from their device.' },
      { title: 'Order in rounds', detail: 'Add more items during the visit and follow order progress.' },
    ],
    faqs: [{ q: 'Does the guest need a separate app?', a: 'The guest ordering flow runs in a web browser.' }],
  }} />;
}
