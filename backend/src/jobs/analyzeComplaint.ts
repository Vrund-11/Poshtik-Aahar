import { db } from '@foodmart/database';

/** Local, deterministic triage; no network or AI API calls. Unrated complaints
 * remain unclassified for human review rather than guessing sentiment. */
export function classifyComplaint(rating: number | null) {
  if (rating === null || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return {
    sentiment: rating <= 2 ? 'NEGATIVE' as const : rating >= 4 ? 'POSITIVE' as const : 'NEUTRAL' as const,
    urgency: rating === 1 ? 'HIGH' as const : rating === 2 ? 'MEDIUM' as const : 'LOW' as const,
  };
}

export async function analyzeComplaint(complaintId: string): Promise<void> {
  try {
    const complaint = await db.complaint.findUnique({
      where: { id: complaintId },
      select: { id: true, rating: true, isAnalyzed: true },
    });
    if (!complaint || complaint.isAnalyzed) return;
    const classification = classifyComplaint(complaint.rating);
    if (!classification) return;
    await db.complaint.updateMany({
      where: { id: complaintId, isAnalyzed: false },
      data: { ...classification, isAnalyzed: true },
    });
  } catch (err) {
    console.error('[Complaint] Local triage failed:', err);
  }
}
