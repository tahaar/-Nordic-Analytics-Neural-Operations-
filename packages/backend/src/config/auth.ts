const provider = (process.env.AUTH_PROVIDER || "entra").toLowerCase();

if (provider !== "entra" && provider !== "google") {
  throw new Error("AUTH_PROVIDER must be 'entra' or 'google'");
}

const clientId = provider === "google" ? process.env.GOOGLE_CLIENT_ID : process.env.AZURE_CLIENT_ID;
const tenantId = process.env.AZURE_TENANT_ID;

if (!clientId) {
  throw new Error(provider === "google" ? "Missing GOOGLE_CLIENT_ID" : "Missing AZURE_CLIENT_ID");
}

if (provider === "entra" && !tenantId) {
  throw new Error("Missing AZURE_TENANT_ID");
}

export const AUTH_CONFIG = {
  provider,
  tenantId,
  clientId,
  audience: clientId,
  issuer:
    provider === "google"
      ? (["https://accounts.google.com", "accounts.google.com"] as [string, string])
      : `https://login.microsoftonline.com/${tenantId}/v2.0`,
  jwksUri:
    provider === "google"
      ? "https://www.googleapis.com/oauth2/v3/certs"
      : `https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`,
  allowedGoogleEmails: (process.env.GOOGLE_ALLOWED_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  adminGoogleEmails: (process.env.GOOGLE_ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
};
