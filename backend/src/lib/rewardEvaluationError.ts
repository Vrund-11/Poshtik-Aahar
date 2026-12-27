/** Expected invalid reward selection, safe to report to the requesting client. */
export class RewardEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RewardEvaluationError';
  }
}
