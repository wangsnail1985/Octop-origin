import { request } from "../request";

/** Public validate/redeem payloads. Invite admin CRUD was removed — users
 * are created by admins (system administrators / department managers); the
 * redeem endpoint stays so codes issued before removal still resolve. */

export interface InviteValidateResponse {
  ok: boolean;
  expires_at?: number;
  role_name?: string | null;
}

export interface InviteRedeemBody {
  code: string;
  username: string;
  password: string;
  display_name?: string | null;
  email?: string | null;
}

export interface InviteRedeemResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: {
    id: number;
    username: string;
    role: string;
    display_name: string | null;
    locale: string;
    permissions?: string[];
  };
}

export const invitesApi = {
  validate: (code: string) =>
    request<InviteValidateResponse>("/auth/invite/validate", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),

  redeem: (body: InviteRedeemBody) =>
    request<InviteRedeemResponse>("/auth/invite/redeem", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
