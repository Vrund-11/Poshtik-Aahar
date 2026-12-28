import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function FeaturesPage() {
  return <SeoFeaturePage config={{
    badge: 'Product overview',
    h1: 'The tools your team uses through a service',
    subtitle: 'Bring guest ordering, the counter, kitchen and billing together in one restaurant workspace.',
    highlights: [
      { title: 'Guest QR ordering', detail: 'Guests can browse the menu, place orders and follow their progress from a browser.' },
      { title: 'Counter and floor', detail: 'Staff can manage table and takeaway orders from the POS workspace.' },
      { title: 'Kitchen display', detail: 'Follow incoming tickets and update order status on the kitchen board.' },
      { title: 'Restaurant operations', detail: 'Manage menu items, ingredients, staff and reporting from the owner workspace.' },
    ],
    faqs: [
      { q: 'What devices can the team use?', a: 'The web interface is designed for browsers on phones, tablets and computers. Device and printer compatibility should be checked with your setup.' },
      { q: 'Can guests order from a menu?', a: 'Yes. A table QR can take guests to a menu and ordering flow in their browser.' },
    ],
  }} />;
}
