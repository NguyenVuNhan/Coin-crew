/** Stores the result of a committed write for retries of the same owner request. */
export interface WriteReceipt {
  userId: string;
  requestId: string;
  fingerprint: string;
  resultJson: string;
  createdAt: string;
}
