"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Shield } from "lucide-react";
import { auth, destination, restore } from "@/lib/session";
import styles from "./auth.module.css";

export default function AuthForm({ register = false }: { register?: boolean }) {
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    restore().then(response => {
      if (!active) return;
      if (response.ok) location.replace(destination());
      else if (response.status !== 401) setError("Connection unavailable. Please try again.");
    }).catch(() => {
      if (active) setError("Connection unavailable. Please try again.");
    }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const displayName = String(fields.get("displayName") ?? "").trim();
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password"));
    if ((register && !displayName) || !password.trim()) {
      setError("Complete all fields.");
      return;
    }
    setPending(true);
    setError("");
    let created = false;
    try {
      if (register) {
        const result = await auth("register", { displayName, email, password });
        if (result.status === 429) throw new Error("rate");
        if (!result.ok) {
          setError("Unable to create this account. Check your details or sign in.");
          return;
        }
        created = true;
      }
      const result = await auth("login", { email, password });
      if (result.ok) {
        location.replace(destination());
        return;
      }
      if (result.status === 429) throw new Error("rate");
      setError(created ? "Account created. Sign in to continue." : "Unable to sign in. Check your details.");
    } catch (error) {
      setError(created ? "Account created. Sign in to continue." :
        error instanceof Error && error.message === "rate" ?
          "Too many attempts. Try again in a minute." : "Connection unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={`app-shell ${styles.page}`}>
      <section className={`panel ${styles.card}`}>
        <div className="brand">
          <div className="brand-logo"><Shield size={22} strokeWidth={2.5} /></div>
          <div><h2>COMMAND-X</h2><span>Defence Trainer</span></div>
        </div>
        <h1>{register ? "Create account" : "Sign in"}</h1>
        <p>{register ? "Register for a trainee account." : "Access your training dashboard."}</p>
        <form onSubmit={submit} aria-busy={pending}>
          {register && <label>Display name
            <input name="displayName" autoComplete="name" maxLength={100} required />
          </label>}
          <label>Email
            <input type="email" name="email" autoComplete="email" maxLength={254} required />
          </label>
          <label>Password
            <input type="password" name="password" autoComplete={register ? "new-password" : "current-password"}
              minLength={12} maxLength={128} required />
          </label>
          {register && <small>Use 12 to 128 characters.</small>}
          {error && <p role="alert">{error}</p>}
          <button className="primary-button" disabled={pending}>
            {pending ? "Please wait..." : register ? "Create account" : "Sign in"}
          </button>
        </form>
        <footer>
          {register ? "Already registered? " : "New to Command-X? "}
          <Link href={register ? "/login" : "/register"}>{register ? "Sign in" : "Create account"}</Link>
        </footer>
      </section>
    </main>
  );
}
