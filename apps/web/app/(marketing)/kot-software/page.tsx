import { SeoFeaturePage } from '../_components/SeoFeaturePage';
export default function KotSoftwarePage() {
  return <SeoFeaturePage config={{
    badge: 'Kitchen display',
    h1: 'Give the kitchen a clearer queue',
    subtitle: 'Follow incoming orders and update their progress from the kitchen display.',
    highlights: [
      { title: 'A view of the work ahead', detail: 'Kitchen staff can follow tickets and move orders through their preparation stages.' },
      { title: 'Connected order updates', detail: 'Status changes are reflected in the restaurant workflow and guest order tracking.' },
    ],
    faqs: [{ q: 'What about printers?', a: 'Printer options depend on the device and setup. Check compatibility and test your hardware before service.' }],
  }} />;
}
