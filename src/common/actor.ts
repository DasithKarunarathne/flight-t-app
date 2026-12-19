export interface Actor {
  spaceId: string;
  email: string;
  role: string; // PASSENGER | STAFF | MANAGER
  /** How the request came in, for the audit log. */
  via: 'AGENT' | 'API';
}
