import { SeoFeaturePage } from '../_components/SeoFeaturePage';
export default function RestaurantBillingSoftwarePage() {
  return <SeoFeaturePage config={{
    badge: 'Restaurant billing',
    h1: 'Bring orders and billing together',
    subtitle: 'Prepare a table bill, record payment methods and review settled activity from the restaurant workspace.',
    highlights: [
      { title: 'Table settlement', detail: 'Bring outstanding table orders together and record the payment received.' },
      { title: 'Reports and export', detail: 'Review day-end activity and export reporting data for further review.' },
    ],
    faqs: [{ q: 'Can restaurant tax settings be configured?', a: 'Tax details can be configured in restaurant settings. Review your settings and accounting requirements before using them.' }],
  }} />;
}
