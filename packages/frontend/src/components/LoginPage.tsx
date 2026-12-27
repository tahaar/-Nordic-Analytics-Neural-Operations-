import React, { useEffect, useRef, useState } from "react";
import { Button, Container, Paper, Stack, Typography } from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { authConfig } from "../authConfig";
import { redirectToLogin } from "../auth/authService";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string;
            callback: (response: { credential: string }) => void;
          }) => void;
          renderButton: (element: HTMLElement, options: { theme: string; size: string; width: number }) => void;
        };
      };
    };
  }
}

export function LoginPage() {
  const googleButton = useRef<HTMLDivElement>(null);
  const [googleError, setGoogleError] = useState("");

  useEffect(() => {
    if (authConfig.provider !== "google" || !authConfig.googleClientId || !googleButton.current) return;

    const renderGoogleButton = () => {
      if (!window.google || !googleButton.current) return;
      window.google.accounts.id.initialize({
        client_id: authConfig.googleClientId,
        callback: ({ credential }) => {
          sessionStorage.setItem("access_token", credential);
          window.location.assign("/");
        },
      });
      window.google.accounts.id.renderButton(googleButton.current, {
        theme: "outline",
        size: "large",
        width: 300,
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (window.google) {
      renderGoogleButton();
    } else if (existingScript) {
      existingScript.addEventListener("load", renderGoogleButton, { once: true });
    } else {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = renderGoogleButton;
      script.onerror = () => setGoogleError("Google sign-in could not be loaded.");
      document.head.appendChild(script);
    }
  }, []);

  return (
    <Container maxWidth="xs" sx={{ pt: 10 }}>
      <Paper sx={{ p: 4, borderRadius: 4, textAlign: "center" }}>
        <Stack spacing={2} alignItems="center">
          <LockOutlinedIcon sx={{ fontSize: 48, color: "primary.main" }} />
          <Typography variant="h5">Nordic Match Center</Typography>
          <Typography variant="body2" color="text.secondary">
            {authConfig.provider === "google"
              ? "Sign in with your Google account to continue."
              : "Sign in with your Entra ID account to continue."}
          </Typography>
          {authConfig.provider === "google" ? (
            authConfig.googleClientId ? (
              <>
                <div ref={googleButton} />
                {googleError && <Typography color="error">{googleError}</Typography>}
              </>
            ) : (
              <Typography color="error">VITE_GOOGLE_CLIENT_ID is not configured.</Typography>
            )
          ) : (
            <Button variant="contained" size="large" fullWidth onClick={redirectToLogin}>
              Login with Entra ID
            </Button>
          )}
        </Stack>
      </Paper>
    </Container>
  );
}
