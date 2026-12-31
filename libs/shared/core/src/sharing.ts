export type SharingPurpose = 'messages' | 'samples' | 'bookingPictures';
export type SharingAnswer = 'yes' | 'no' | null;
export const SHARING_PURPOSES: readonly SharingPurpose[] = ['messages', 'samples', 'bookingPictures'];

/** Raise a number when the text of that switch changes in meaning: everyone is asked again. */
export const SHARING_TEXT_VERSION: Record<SharingPurpose, number> = {
  messages: 1,
  samples: 1,
  bookingPictures: 1,
};

export interface SharingView {
  answers: Record<SharingPurpose, SharingAnswer>;
  available: Record<SharingPurpose, boolean>;
  askAgain: SharingPurpose[];
}

export interface SharingChange {
  purpose: SharingPurpose;
  choice: 'yes' | 'no';
  textVersion: number;
}
