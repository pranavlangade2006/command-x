"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { LiveProvider } from "./Live";
import { Settings } from "lucide-react";
import { auth, restore, type Profile } from "@/lib/session";
import styles from "./auth.module.css";

const Session = createContext<Profile | null>(null);

export function SessionProvider({ profile, children }: {
  profile: Profile | null;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!profile) return;
    const verify = async () => {
      if (document.hidden) return;
      try {
        const response = await restore();
        if (response.status === 401) location.replace("/login");
        if (response.ok) {
          const current: Profile = await response.json();
          if (current.id !== profile.id || current.role !== profile.role || current.displayName !== profile.displayName) {
            location.reload();
          }
        }
      } catch {
        // A temporary network interruption is retried at the next check.
      }
    };
    const timer = window.setInterval(verify, 60000);
    const onStorage = (event: StorageEvent) => {
      if (event.key === "cx-logout") location.replace("/login");
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [profile]);
  return <Session.Provider value={profile}>
    {profile ? <LiveProvider>{children}</LiveProvider> : children}
  </Session.Provider>;
}

export function useProfile() {
  const profile = useContext(Session);
  if (!profile) throw new Error("Missing authenticated profile");
  return profile;
}

export function AccountSettings() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const profile = useProfile();

  async function logout() {
    setPending(true);
    setError(false);
    try {
      let response = await auth("logout", {});
      if (response.status === 401) {
        const renewed = await restore();
        response = renewed.ok ? await auth("logout", {}) : renewed;
      }
      if (!response.ok && response.status !== 401) throw new Error();
      localStorage.setItem("cx-logout", String(Date.now()));
      location.replace("/login");
    } catch {
      setError(true);
      setPending(false);
    }
  }

  return (
    <>
      <a href="#settings" className="settings-link" onClick={event => {
        event.preventDefault();
        dialog.current?.showModal();
      }}>
        <Settings size={18} />
        Settings
      </a>
      <dialog ref={dialog} className={styles.dialog} aria-label="Account settings">
        <h2>Account settings</h2>
        <p>{profile.displayName}</p>
        {error && <p role="alert">Could not sign out. Try again.</p>}
        <div className={styles.actions}>
          <button className="primary-button" onClick={() => dialog.current?.close()}>Close</button>
          <button className="danger-button" disabled={pending} onClick={logout}>
            {pending ? "Signing out..." : "Log out"}
          </button>
        </div>
      </dialog>
    </>
  );
}
