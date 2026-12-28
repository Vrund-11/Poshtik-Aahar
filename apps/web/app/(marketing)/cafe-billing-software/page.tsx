import { SeoFeaturePage } from '../_components/SeoFeaturePage';
export default function CafeBillingSoftwarePage() {
  return <SeoFeaturePage config={{
    badge: 'Cafe and counter',
    h1: 'A workspace for your cafe service',
    subtitle: 'Manage counter orders, menus and day-to-day restaurant activity in one place.',
    highlights: [
      { title: 'Counter and takeaway', detail: 'Enter walk-in orders and keep an eye on takeaway preparation and pickup.' },
      { title: 'Menu and operations', detail: 'Organise dishes and ingredients alongside the rest of your restaurant workflow.' },
    ],
    faqs: [{ q: 'What happens when connectivity drops?', a: 'Some counter workflows can queue changes locally. Test offline recovery on your devices and reconcile queued work before settling elsewhere.' }],
  }} />;
}
