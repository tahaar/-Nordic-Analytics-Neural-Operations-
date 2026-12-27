export const authConfig = {
  provider: (import.meta.env.VITE_AUTH_PROVIDER || "entra").toLowerCase(),
  tenantId: import.meta.env.VITE_AZURE_TENANT_ID as string,
  clientId: import.meta.env.VITE_AZURE_CLIENT_ID as string,
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID as string,
  googleAdminEmails: (import.meta.env.VITE_GOOGLE_ADMIN_EMAILS || "")
    .split(",")
    .map((email: string) => email.trim().toLowerCase())
    .filter(Boolean),
  get redirectUri() {
    return window.location.origin + "/auth/callback";
  },
  get logoutRedirectUri() {
    return window.location.origin + "/auth/logout-complete";
  },
  get authority() {
    return `https://login.microsoftonline.com/${import.meta.env.VITE_AZURE_TENANT_ID as string}/v2.0`;
  },
};
