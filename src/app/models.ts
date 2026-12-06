export interface Capture {
  id: number;
  name: string;
  /** lower-case caption used under / beside the capture */
  label: string;
  /** e.g. "Camera: SDOT" - the API asks us to keep this when displaying cameras */
  attribution: string;
  imageUrl: string;
}

export interface Moment {
  label: string;
  capturedAt: Date;
  captures: Capture[];
}

export interface SearchResponse {
  label: string;
  total: number;
  cameras: { id: number; name: string; attribution: string; lat: number; lng: number; image: string }[];
}
