// server.ts
import { execFile, spawn } from "child_process";
import dotenv from "dotenv";
import crypto2 from "crypto";
import dns2 from "dns/promises";
import express from "express";
import fs2 from "fs";
import http from "http";
import net2 from "net";
import os from "os";
import path2 from "path";
import { Readable } from "stream";
import { fileURLToPath } from "url";
import { promisify } from "util";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getApp, getApps, initializeApp as initializeFirebaseAdminApp } from "firebase-admin/app";
import { getAuth as getFirebaseAdminAuth } from "firebase-admin/auth";
import { getFirestore as getFirebaseAdminFirestore } from "firebase-admin/firestore";

// server/neonFirestoreRoutes.ts
import { FieldValue, Timestamp } from "firebase-admin/firestore";
var DOC_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
var ALLOWED_SUB_STATUSES = /* @__PURE__ */ new Set(["active", "paused", "revoked"]);
var ALLOWED_ACCESS_TYPES = /* @__PURE__ */ new Set([
  "all-movies",
  "per-movie",
  "timed",
  "music-upload"
]);
function isPermissionDeniedError(err) {
  if (!err || typeof err !== "object") return false;
  const code = err.code;
  if (code === 7 || code === "permission-denied" || code === "PERMISSION_DENIED") return true;
  const msg = String(err.message || "").toLowerCase();
  return msg.includes("permission_denied") || msg.includes("missing or insufficient permissions") || msg.includes("insufficient permission");
}
function handleAdminFsError(res, err, actionLabel) {
  if (isPermissionDeniedError(err)) {
    res.setHeader("Cache-Control", "no-store");
    res.status(503).json({
      error: "firestore_admin_unavailable",
      message: "Server Firestore access is pending. Grant roles/datastore.user to the preview service account on your Firebase project."
    });
    return;
  }
  console.warn(`[firestore-api] ${actionLabel} failed:`, err instanceof Error ? err.message : err);
  res.status(500).json({
    error: "firestore_operation_failed",
    message: `Unable to ${actionLabel}.`
  });
}
function serializeValue(val) {
  if (val === null || val === void 0) return val;
  if (val instanceof Timestamp) {
    return { seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (typeof val === "object" && typeof val.toMillis === "function") {
    const ms = Number(val.toMillis());
    if (Number.isFinite(ms)) {
      return { seconds: Math.floor(ms / 1e3), nanoseconds: ms % 1e3 * 1e6 };
    }
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== void 0) out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}
function serializeDoc(id, data) {
  const obj = serializeValue(data || {});
  if (typeof obj.id !== "string" || !obj.id) obj.id = id;
  return obj;
}
function sanitizeStringArray(raw, maxItems, maxLen = 128) {
  if (!Array.isArray(raw)) return null;
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = item.trim();
    if (!clean || clean.length > maxLen || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}
function sanitizePlainObject(raw, depth = 0) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 5) return null;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (k.length === 0 || k.length > 80) continue;
    if (v === null || typeof v === "boolean") {
      out[k] = v;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = v;
    } else if (typeof v === "string") {
      out[k] = v.slice(0, 8e3);
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 500).map((entry) => {
        if (entry === null || typeof entry === "boolean" || typeof entry === "number") return entry;
        if (typeof entry === "string") return entry.slice(0, 2e3);
        if (typeof entry === "object" && !Array.isArray(entry)) {
          return sanitizePlainObject(entry, depth + 1) || {};
        }
        return null;
      });
    } else if (typeof v === "object") {
      const nested = sanitizePlainObject(v, depth + 1);
      if (nested) out[k] = nested;
    }
  }
  return out;
}
function registerNeonFirestoreRoutes(app, deps) {
  const { verifyCaller, isServerRootOwner: isServerRootOwner2, getAdminFirestore: getAdminFirestore2, bootstrappedAdminEmails } = deps;
  async function requireAuth(req, res) {
    const authResult = await verifyCaller(req);
    if (!authResult?.user?.uid || authResult.user.signInProvider === "anonymous") {
      res.status(401).json({ error: "Authentication is required." });
      return null;
    }
    return authResult.user;
  }
  async function isVerifiedAdmin(db, caller) {
    if (isServerRootOwner2(caller)) return true;
    const adminSnap = await db.collection("admins").doc(caller.uid).get();
    return adminSnap.exists;
  }
  async function requireAdmin(req, res) {
    const caller = await requireAuth(req, res);
    if (!caller) return null;
    try {
      const db = getAdminFirestore2();
      const adminOk = await isVerifiedAdmin(db, caller);
      if (!adminOk) {
        res.status(403).json({ error: "Admin access is required." });
        return null;
      }
      return { caller, db };
    } catch (err) {
      handleAdminFsError(res, err, "verify admin access");
      return null;
    }
  }
  app.get("/api/firestore/me", async (req, res) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    try {
      const db = getAdminFirestore2();
      const isAdmin = await isVerifiedAdmin(db, caller);
      const userRef = db.collection("users").doc(caller.uid);
      const userSnap = await userRef.get();
      const safeEmail = (caller.email || "user@calmaleng.net").trim().slice(0, 200);
      const safeDisplayName = ((caller.displayName || "").trim() || safeEmail.split("@")[0] || "Member").slice(0, 100);
      let profileData;
      if (!userSnap.exists) {
        const created = {
          uid: caller.uid,
          email: safeEmail,
          displayName: safeDisplayName,
          role: isAdmin ? "admin" : "user",
          isSubscribed: false,
          activePlanId: "none",
          activePlanLabel: "",
          watchlist: [],
          downloads: [],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        };
        await userRef.set(created);
        const fresh = await userRef.get();
        profileData = serializeDoc(caller.uid, fresh.data());
      } else {
        const existing = userSnap.data() || {};
        if (isAdmin && existing.role !== "admin") {
          const patch = {
            role: "admin",
            updatedAt: FieldValue.serverTimestamp()
          };
          if (!Array.isArray(existing.watchlist)) patch.watchlist = [];
          if (!Array.isArray(existing.downloads)) patch.downloads = [];
          await userRef.update(patch);
          existing.role = "admin";
        }
        profileData = serializeDoc(caller.uid, existing);
      }
      const subsSnap = await db.collection("subscriptions").where("userId", "==", caller.uid).limit(100).get();
      const subscriptions = subsSnap.docs.map((d) => serializeDoc(d.id, d.data()));
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ profile: profileData, isAdmin, subscriptions });
    } catch (err) {
      handleAdminFsError(res, err, "load user profile");
    }
  });
  app.patch("/api/firestore/me/profile", async (req, res) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const rawName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    const displayName = rawName.slice(0, 100);
    if (!displayName) {
      res.status(400).json({ error: "Display name is required." });
      return;
    }
    try {
      const db = getAdminFirestore2();
      await db.collection("users").doc(caller.uid).set(
        {
          uid: caller.uid,
          displayName,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, displayName });
    } catch (err) {
      handleAdminFsError(res, err, "update display name");
    }
  });
  app.patch("/api/firestore/me/watchlist", async (req, res) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const watchlist = sanitizeStringArray(req.body?.watchlist, 200, 128);
    if (!watchlist) {
      res.status(400).json({ error: "watchlist must be an array of IDs." });
      return;
    }
    try {
      const db = getAdminFirestore2();
      await db.collection("users").doc(caller.uid).set(
        {
          uid: caller.uid,
          watchlist,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, watchlist });
    } catch (err) {
      handleAdminFsError(res, err, "update watchlist");
    }
  });
  app.patch("/api/firestore/me/downloads", async (req, res) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const downloads = sanitizeStringArray(req.body?.downloads, 200, 128);
    if (!downloads) {
      res.status(400).json({ error: "downloads must be an array of IDs." });
      return;
    }
    try {
      const db = getAdminFirestore2();
      await db.collection("users").doc(caller.uid).set(
        {
          uid: caller.uid,
          downloads,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, downloads });
    } catch (err) {
      handleAdminFsError(res, err, "update downloads");
    }
  });
  app.get("/api/firestore/admin/overview", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    try {
      const { db } = ctx;
      const [usersSnap, subsSnap, storageSnap, agentRegsSnap] = await Promise.all([
        db.collection("users").orderBy("createdAt", "desc").limit(200).get().catch(
          () => db.collection("users").limit(200).get()
        ),
        db.collection("subscriptions").orderBy("createdAt", "desc").limit(500).get().catch(
          () => db.collection("subscriptions").limit(500).get()
        ),
        db.collection("storage_files").limit(500).get().catch(() => null),
        db.collection("agent_registrations").limit(200).get().catch(() => null)
      ]);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({
        users: usersSnap.docs.map((d) => serializeDoc(d.id, d.data())),
        subscriptions: subsSnap.docs.map((d) => serializeDoc(d.id, d.data())),
        storageAssets: storageSnap ? storageSnap.docs.map((d) => serializeDoc(d.id, d.data())) : [],
        agentRegistrations: agentRegsSnap ? agentRegsSnap.docs.map((d) => serializeDoc(d.id, d.data())) : []
      });
    } catch (err) {
      handleAdminFsError(res, err, "load admin overview");
    }
  });
  app.patch("/api/firestore/admin/site-appearance", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const settings = sanitizePlainObject(req.body?.settings);
    if (!settings) {
      res.status(400).json({ error: "Valid settings object is required." });
      return;
    }
    try {
      await ctx.db.collection("settings").doc("appearance").set(
        {
          ...settings,
          updatedBy: ctx.caller.uid,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "save site appearance");
    }
  });
  app.put("/api/firestore/admin/poster-order", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const posterOrderIds = sanitizeStringArray(req.body?.posterOrderIds, 1e3, 128);
    if (!posterOrderIds) {
      res.status(400).json({ error: "posterOrderIds must be an array of IDs." });
      return;
    }
    try {
      await ctx.db.collection("settings").doc("appearance").set(
        {
          posterOrderIds,
          updatedBy: ctx.caller.uid,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, posterOrderIds });
    } catch (err) {
      handleAdminFsError(res, err, "save poster order");
    }
  });
  app.put("/api/firestore/admin/pricing-plans", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const rawPlans = req.body?.plans;
    if (!Array.isArray(rawPlans) || rawPlans.length > 20) {
      res.status(400).json({ error: "Provide up to 20 pricing plans." });
      return;
    }
    const seen = /* @__PURE__ */ new Set();
    const plans = [];
    for (const raw of rawPlans) {
      if (!raw || typeof raw !== "object") {
        res.status(400).json({ error: "Invalid pricing plan entry." });
        return;
      }
      const p = raw;
      const id = typeof p.id === "string" ? p.id.trim().slice(0, 64) : "";
      const label = typeof p.label === "string" ? p.label.trim().slice(0, 60) : "";
      const subtitle = typeof p.subtitle === "string" ? p.subtitle.trim().slice(0, 100) : "";
      const priceUgx = Math.round(Number(p.priceUgx));
      if (!id || !DOC_ID_RE.test(id) || !label || !subtitle || !Number.isInteger(priceUgx) || priceUgx < 1) {
        res.status(400).json({ error: "Each pricing plan needs a valid id, label, subtitle, and priceUgx." });
        return;
      }
      if (seen.has(id)) {
        res.status(400).json({ error: `Duplicate pricing plan ID "${id}".` });
        return;
      }
      seen.add(id);
      const next = {
        id,
        label,
        subtitle,
        priceUgx,
        accessType: typeof p.accessType === "string" && ALLOWED_ACCESS_TYPES.has(p.accessType) ? p.accessType : "timed"
      };
      if (p.durationMinutes !== void 0) {
        const mins = Math.round(Number(p.durationMinutes));
        if (Number.isInteger(mins) && mins >= 0 && mins <= 5256e3) {
          next.durationMinutes = mins;
        }
      }
      if (typeof p.tag === "string" && p.tag.trim()) {
        next.tag = p.tag.trim().slice(0, 24);
      }
      plans.push(next);
    }
    try {
      await ctx.db.collection("settings").doc("pricing").set({
        plans,
        updatedBy: ctx.caller.uid,
        updatedAt: FieldValue.serverTimestamp()
      });
      res.status(200).json({ ok: true, plans });
    } catch (err) {
      handleAdminFsError(res, err, "save pricing plans");
    }
  });
  app.patch("/api/firestore/admin/users/:uid/role", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || "").trim();
    const newRole = req.body?.role === "admin" ? "admin" : req.body?.role === "user" ? "user" : "";
    if (!DOC_ID_RE.test(targetUid) || !newRole) {
      res.status(400).json({ error: "Valid target uid and role (user|admin) are required." });
      return;
    }
    try {
      const userRef = ctx.db.collection("users").doc(targetUid);
      const userSnap = await userRef.get();
      if (!userSnap.exists) {
        res.status(404).json({ error: "User not found." });
        return;
      }
      const userData = userSnap.data() || {};
      const targetEmail = typeof userData.email === "string" ? userData.email.trim().toLowerCase() : "";
      if (targetEmail && bootstrappedAdminEmails.has(targetEmail) && newRole !== "admin") {
        res.status(400).json({ error: "The owner account cannot be demoted." });
        return;
      }
      const adminRef = ctx.db.collection("admins").doc(targetUid);
      const batch = ctx.db.batch();
      batch.update(userRef, { role: newRole, updatedAt: FieldValue.serverTimestamp() });
      if (newRole === "admin") {
        batch.set(
          adminRef,
          {
            uid: targetUid,
            email: targetEmail || "admin@wanluomovies.local",
            grantedBy: ctx.caller.uid,
            createdAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      } else {
        batch.delete(adminRef);
      }
      await batch.commit();
      res.status(200).json({ ok: true, uid: targetUid, role: newRole });
    } catch (err) {
      handleAdminFsError(res, err, "update user role");
    }
  });
  app.patch("/api/firestore/admin/users/:uid/display-name", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || "").trim();
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim().slice(0, 100) : "";
    if (!DOC_ID_RE.test(targetUid) || !displayName) {
      res.status(400).json({ error: "Valid target uid and displayName are required." });
      return;
    }
    try {
      await ctx.db.collection("users").doc(targetUid).update({
        displayName,
        updatedAt: FieldValue.serverTimestamp()
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "update user display name");
    }
  });
  app.delete("/api/firestore/admin/users/:uid", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || "").trim();
    if (!DOC_ID_RE.test(targetUid)) {
      res.status(400).json({ error: "Invalid target uid." });
      return;
    }
    try {
      const userRef = ctx.db.collection("users").doc(targetUid);
      const snap = await userRef.get();
      const targetEmail = typeof snap.data()?.email === "string" ? String(snap.data()?.email).trim().toLowerCase() : "";
      if (targetEmail && bootstrappedAdminEmails.has(targetEmail)) {
        res.status(400).json({ error: "The owner account cannot be deleted." });
        return;
      }
      const batch = ctx.db.batch();
      batch.delete(userRef);
      batch.delete(ctx.db.collection("admins").doc(targetUid));
      await batch.commit();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "delete user profile");
    }
  });
  app.put("/api/firestore/admin/catalog/:id", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const itemId = String(req.params.id || "").trim();
    const payload = sanitizePlainObject(req.body?.item);
    if (!DOC_ID_RE.test(itemId) || !payload) {
      res.status(400).json({ error: "Valid catalog ID and item payload are required." });
      return;
    }
    try {
      await ctx.db.collection("catalog").doc(itemId).set(
        {
          ...payload,
          id: itemId,
          updatedBy: ctx.caller.uid,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, id: itemId });
    } catch (err) {
      handleAdminFsError(res, err, "save catalog item");
    }
  });
  app.delete("/api/firestore/admin/catalog/:id", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const itemId = String(req.params.id || "").trim();
    if (!DOC_ID_RE.test(itemId)) {
      res.status(400).json({ error: "Invalid catalog ID." });
      return;
    }
    try {
      await ctx.db.collection("catalog").doc(itemId).delete();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "delete catalog item");
    }
  });
  app.patch("/api/firestore/admin/subscriptions/:id/status", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const subId = String(req.params.id || "").trim();
    const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
    if (!DOC_ID_RE.test(subId) || !ALLOWED_SUB_STATUSES.has(status)) {
      res.status(400).json({ error: "Valid subscription ID and status are required." });
      return;
    }
    try {
      await ctx.db.collection("subscriptions").doc(subId).update({
        status,
        updatedAt: FieldValue.serverTimestamp()
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "update subscription status");
    }
  });
  app.delete("/api/firestore/admin/subscriptions/:id", async (req, res) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const subId = String(req.params.id || "").trim();
    if (!DOC_ID_RE.test(subId)) {
      res.status(400).json({ error: "Invalid subscription ID." });
      return;
    }
    try {
      await ctx.db.collection("subscriptions").doc(subId).delete();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, "delete subscription");
    }
  });
}

// src/data/paymentGateways.ts
var DEFAULT_PAYMENT_GATEWAY_ID = "pesajet";
var PAYMENT_GATEWAYS = [
  {
    id: "pesajet",
    name: "PesaJet",
    description: "Unified East African mobile money API for MTN MoMo & Airtel Money collections and payouts.",
    checkoutMode: "push",
    phoneRequired: true,
    networks: "mtn-airtel",
    fields: [
      { id: "publicKey", label: "Public Key (pk_...)", type: "text", optional: false },
      { id: "secretKey", label: "Secret Key (sk_...)", type: "password", optional: false },
      { id: "webhookSecret", label: "Webhook Signing Secret (optional)", type: "password", optional: true },
      { id: "apiBaseUrl", label: "API Base URL override (optional)", type: "text", optional: true },
      { id: "mode", label: "Environment", type: "environment", optional: false }
    ]
  },
  {
    id: "pesapal",
    name: "Pesapal",
    description: "Hosted card and mobile-money checkout (MTN MoMo, Airtel Money & cards).",
    checkoutMode: "redirect",
    phoneRequired: false,
    networks: "none",
    fields: [
      { id: "consumerKey", label: "Consumer key", type: "text", optional: false },
      { id: "consumerSecret", label: "Consumer secret", type: "password", optional: false },
      { id: "mode", label: "Environment", type: "environment", optional: false }
    ]
  },
  {
    id: "airtel",
    name: "Airtel Money",
    description: "Direct Airtel Money Uganda mobile-money prompt (PIN push to phone).",
    checkoutMode: "push",
    phoneRequired: true,
    networks: "none",
    fields: [
      { id: "clientId", label: "Client ID", type: "text", optional: false },
      { id: "clientSecret", label: "Client secret", type: "password", optional: false },
      { id: "country", label: "Country code (default UG)", type: "text", optional: true },
      { id: "currency", label: "Currency (default UGX)", type: "text", optional: true },
      { id: "mode", label: "Environment", type: "environment", optional: false }
    ]
  },
  {
    id: "mtn",
    name: "MTN MoMo",
    description: "Direct MTN MoMo Uganda PIN push for subscriptions and Mobile Money payouts.",
    checkoutMode: "push",
    phoneRequired: true,
    networks: "none",
    fields: [
      { id: "apiUser", label: "Collection API User (UUID)", type: "text", optional: false },
      { id: "apiKey", label: "Collection API Key", type: "password", optional: false },
      { id: "subscriptionKey", label: "Collection Subscription Key (Primary)", type: "password", optional: false },
      { id: "disbursementSubscriptionKey", label: "Disbursement Subscription Key (optional)", type: "password", optional: true },
      { id: "disbursementApiUser", label: "Disbursement API User (optional)", type: "text", optional: true },
      { id: "disbursementApiKey", label: "Disbursement API Key (optional)", type: "password", optional: true },
      { id: "targetEnvironment", label: "Target environment (default mtnuganda)", type: "text", optional: true },
      { id: "apiBaseUrl", label: "API Base URL override (optional)", type: "text", optional: true },
      { id: "mode", label: "Environment", type: "environment", optional: false }
    ]
  }
];
var BUILTIN_GATEWAY_DEFINITIONS = PAYMENT_GATEWAYS.map(
  (gateway) => ({
    id: gateway.id,
    name: gateway.name,
    description: gateway.description,
    kind: "preset",
    presetProvider: gateway.id,
    checkoutMode: gateway.checkoutMode,
    phoneRequired: gateway.phoneRequired,
    networks: gateway.networks,
    fields: gateway.fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
      optional: field.optional
    })),
    isBuiltIn: true
  })
);
function isPresetProviderId(value) {
  return PAYMENT_GATEWAYS.some((gateway) => gateway.id === value);
}
function getPaymentGateway(id, customGateways) {
  return BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === id) || customGateways?.find((gateway) => gateway.id === id);
}
function slugifyGatewayId(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

// paymentGatewayService.ts
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
function normalizePaymentAmount(raw) {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("Enter a valid payment amount greater than 0.");
  }
  const rounded = Math.round(num * 100) / 100;
  if (rounded <= 0) {
    throw new Error("Payment amount must be at least 0.01.");
  }
  return rounded;
}
function normalizePaymentCurrency(raw) {
  const cleaned = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : "UGX";
}
function normalizeSubscriptionPhone(raw) {
  if (typeof raw !== "string") return void 0;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return void 0;
  const digits = cleaned.replace(/\D/g, "");
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `+${digits}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits}`;
  if (cleaned.length >= 7 && cleaned.length <= 32 && /^[0-9+()\- ]{7,32}$/.test(cleaned)) {
    return cleaned;
  }
  return void 0;
}
function parseFlexibleAmount(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const cleaned = raw.replace(/,/g, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
function sanitizeFailureReason(raw) {
  if (typeof raw === "string") {
    const clean = raw.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
    if (!clean || clean.startsWith("<") || clean.startsWith("{") || clean.startsWith("[")) {
      return null;
    }
    return clean.slice(0, 220);
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw;
    return sanitizeFailureReason(obj.message) || sanitizeFailureReason(obj.description) || sanitizeFailureReason(obj.reason) || sanitizeFailureReason(obj.error) || sanitizeFailureReason(obj.code);
  }
  return null;
}
var GatewayAmountLimitError = class extends Error {
  constructor(provider, message) {
    super(message);
    this.name = "GatewayAmountLimitError";
    this.provider = provider;
  }
};
function isGatewayAmountLimitError(error) {
  if (error instanceof GatewayAmountLimitError) return true;
  if (!(error instanceof Error)) return false;
  return /exceed(?:s|ed)?\s+(?:the\s+)?(?:transaction\s+|single\s+)?limit|amount[_\s-]*(?:exceeds|above|over)[_\s-]*limit|limit[_\s-]*exceeded|maximum\s+(?:transaction\s+)?amount/i.test(
    error.message
  );
}
var GATEWAY_ROW_PROVIDER = "pesapal";
var GATEWAY_AAD = Buffer.from("payment-gateway:pesapal:v1");
var GATEWAY_HKDF_INFO = "calmaleng-pesapal-credentials-v1";
var GATEWAY_SECRET_AAD = Buffer.from("payment-gateway-secret:v1");
var cachedPesapalIpn = null;
var GATEWAY_FIELDS = {
  pesapal: ["consumerKey", "consumerSecret"],
  airtel: ["clientId", "clientSecret"],
  mtn: ["apiUser", "apiKey", "subscriptionKey"],
  pesajet: ["publicKey", "secretKey"]
};
var VAULT_DIR = process.env.VERCEL ? path.join("/tmp", "calmaleng-data") : path.resolve(process.cwd(), ".data");
var VAULT_FILE = path.join(VAULT_DIR, "gateway-secrets.enc.json");
var VAULT_KEY_FILE = path.join(VAULT_DIR, ".gateway-key");
var cachedVaultMasterSecret = null;
function getSupabaseServiceConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") return null;
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}
function getLocalVaultMasterSecret() {
  const envKey = (process.env.GATEWAY_SECRETS_KEY || "").trim();
  if (envKey) {
    return Buffer.from(envKey, "utf8");
  }
  if (cachedVaultMasterSecret) {
    return cachedVaultMasterSecret;
  }
  try {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
    if (fs.existsSync(VAULT_KEY_FILE)) {
      const existing = fs.readFileSync(VAULT_KEY_FILE, "utf8").trim();
      if (existing.length >= 32) {
        cachedVaultMasterSecret = Buffer.from(existing, "utf8");
        return cachedVaultMasterSecret;
      }
    }
  } catch {
  }
  const generated = crypto.randomBytes(32).toString("hex");
  try {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
    fs.writeFileSync(VAULT_KEY_FILE, generated, { mode: 384 });
  } catch {
  }
  cachedVaultMasterSecret = Buffer.from(generated, "utf8");
  return cachedVaultMasterSecret;
}
function getOrderSigningKey() {
  const config = getSupabaseServiceConfig();
  const baseSecret = config ? Buffer.from(config.key) : getLocalVaultMasterSecret();
  return Buffer.from(crypto.hkdfSync("sha256", baseSecret, "calmaleng-payment-order-v1", "hmac-sha256", 32));
}
function encryptionKey() {
  const config = getSupabaseServiceConfig();
  const baseSecret = config ? Buffer.from(config.key) : getLocalVaultMasterSecret();
  return Buffer.from(crypto.hkdfSync("sha256", baseSecret, GATEWAY_HKDF_INFO, "aes-256-gcm", 32));
}
function encryptStore(store) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(GATEWAY_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(store), "utf8"), cipher.final()]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64")
  });
}
function isValidGatewayIdFormat(id) {
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(id);
}
function isBlockedIpAddress(rawIp) {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!ip) return true;
  if (ip.startsWith("::ffff:")) {
    return isBlockedIpAddress(ip.slice("::ffff:".length));
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 0 || a === 192 && b === 168 || a === 198 && (b === 18 || b === 19) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    return ip === "::" || ip === "::1" || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb") || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("ff");
  }
  return true;
}
function isBlockedPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "::" || host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("::ffff:")) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIpAddress(host);
  }
  return !host.includes(".");
}
async function assertSafeCustomGatewayUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new Error("Gateway endpoint URL must be between 8 and 500 characters.");
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid https:// URL for the gateway endpoint.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Gateway endpoint URLs must use https://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Gateway endpoint URLs cannot contain embedded credentials.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isBlockedPrivateHost(host)) {
    throw new Error("Private or local network URLs are not allowed for payment gateways.");
  }
  if (!net.isIP(host)) {
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (records.length === 0) {
      throw new Error(`Unable to resolve host "${host}". Check the gateway URL.`);
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        throw new Error("Gateway URL resolves to a restricted network address.");
      }
    }
  }
  return parsed;
}
function validateCustomGatewayDefinitionInput(raw, existingCustomGateways = []) {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length < 1 || name.length > 80) {
    throw new Error("Enter a gateway name (1\u201380 characters).");
  }
  const description = typeof raw.description === "string" ? raw.description.trim().slice(0, 240) : "";
  const requestedId = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().toLowerCase() : slugifyGatewayId(name);
  if (!isValidGatewayIdFormat(requestedId)) {
    throw new Error("Gateway ID must start with a letter or number and contain only lowercase letters, numbers, hyphens, or underscores.");
  }
  if (isPresetProviderId(requestedId) || requestedId === "custom") {
    throw new Error(`"${requestedId}" is reserved for a built-in provider. Choose a different name or ID.`);
  }
  const checkoutMode = raw.checkoutMode === "push" ? "push" : "redirect";
  const phoneRequired = raw.phoneRequired === true || checkoutMode === "push";
  const networks = raw.networks === "mtn-airtel" ? "mtn-airtel" : "none";
  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  const fields = [];
  const seenFieldIds = /* @__PURE__ */ new Set();
  for (const item of rawFields.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const rec = item;
    const rawFid = typeof rec.id === "string" ? rec.id.trim() : "";
    const fid = rawFid.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 48);
    const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 64) : "";
    const type = rec.type === "password" || rec.type === "environment" || rec.type === "text" ? rec.type : "text";
    if (!fid || !label || seenFieldIds.has(fid)) continue;
    seenFieldIds.add(fid);
    fields.push({ id: fid, label, type, optional: rec.optional === true });
  }
  if (fields.length === 0) {
    throw new Error("Add at least one credential field for this gateway.");
  }
  const rawCfg = raw.customConfig && typeof raw.customConfig === "object" ? raw.customConfig : {};
  const str = (v, max) => typeof v === "string" ? v.trim().slice(0, max) : "";
  const initializeUrl = str(rawCfg.initializeUrl, 500);
  const statusUrl = str(rawCfg.statusUrl, 500);
  const healthUrl = str(rawCfg.healthUrl, 500);
  const statusMethod = rawCfg.statusMethod === "POST" ? "POST" : "GET";
  const authScheme = rawCfg.authScheme === "x-api-key" || rawCfg.authScheme === "basic" || rawCfg.authScheme === "custom-header" || rawCfg.authScheme === "bearer" ? rawCfg.authScheme : "bearer";
  const authHeaderName = str(rawCfg.authHeaderName, 64);
  const credentialField = str(rawCfg.credentialField, 64);
  const secondaryCredentialField = str(rawCfg.secondaryCredentialField, 64);
  if (!/^https:\/\/[^\s]+$/.test(initializeUrl) || initializeUrl.length < 8) {
    throw new Error("Initialize URL must be a valid https:// URL.");
  }
  if (!/^https:\/\/[^\s]+$/.test(statusUrl) || statusUrl.length < 8) {
    throw new Error("Status check URL must be a valid https:// URL.");
  }
  if (healthUrl && !/^https:\/\/[^\s]+$/.test(healthUrl)) {
    throw new Error("Health check URL must be blank or a valid https:// URL.");
  }
  if (authScheme === "custom-header" && !/^[a-zA-Z0-9-]{2,64}$/.test(authHeaderName)) {
    throw new Error("Enter a valid HTTP header name (e.g. X-Merchant-Key) for custom header auth.");
  }
  if (!credentialField || !fields.some((f) => f.id === credentialField)) {
    throw new Error("Select a valid primary credential field.");
  }
  if (secondaryCredentialField && !fields.some((f) => f.id === secondaryCredentialField)) {
    throw new Error("Selected secondary credential field does not exist in this gateway.");
  }
  const customConfig = {
    initializeUrl,
    statusUrl,
    healthUrl,
    statusMethod,
    authScheme,
    authHeaderName,
    credentialField,
    secondaryCredentialField,
    redirectUrlPath: str(rawCfg.redirectUrlPath, 120),
    referencePath: str(rawCfg.referencePath, 120),
    statusPath: str(rawCfg.statusPath, 120),
    successValues: str(rawCfg.successValues, 120) || "completed,success,successful,paid",
    amountPath: str(rawCfg.amountPath, 120),
    currencyPath: str(rawCfg.currencyPath, 120)
  };
  if (existingCustomGateways.some((g) => g.id === requestedId && g.kind !== "custom")) {
    throw new Error("Cannot overwrite a built-in payment gateway.");
  }
  return {
    id: requestedId,
    name,
    description: description || `${checkoutMode === "push" ? "Mobile money push" : "Hosted checkout"} via ${name}.`,
    kind: "custom",
    presetProvider: "custom",
    checkoutMode,
    phoneRequired,
    networks,
    fields,
    customConfig,
    isBuiltIn: false
  };
}
function sanitizeStoredCustomGateway(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw;
  if (rec.kind !== "custom") return null;
  try {
    return validateCustomGatewayDefinitionInput(rec);
  } catch {
    return null;
  }
}
function normalizeStore(parsed) {
  if (parsed.credentials && typeof parsed.credentials === "object") {
    const credentials = {};
    for (const [id, creds] of Object.entries(parsed.credentials)) {
      if (!isValidGatewayIdFormat(id) || !creds || typeof creds !== "object" || Array.isArray(creds)) continue;
      const cleanCreds = {};
      for (const [k, v] of Object.entries(creds)) {
        if (typeof v === "string") cleanCreds[k] = v;
      }
      if (Object.keys(cleanCreds).length > 0) {
        credentials[id] = cleanCreds;
      }
    }
    const validatedAt = {};
    if (parsed.validatedAt && typeof parsed.validatedAt === "object") {
      for (const [id, ts] of Object.entries(parsed.validatedAt)) {
        if (isValidGatewayIdFormat(id) && typeof ts === "string" && ts.trim()) {
          validatedAt[id] = ts.trim();
        }
      }
    }
    const gateways = [];
    const seenIds = /* @__PURE__ */ new Set();
    if (Array.isArray(parsed.gateways)) {
      for (const gw of parsed.gateways) {
        const clean = sanitizeStoredCustomGateway(gw);
        if (clean && !seenIds.has(clean.id)) {
          seenIds.add(clean.id);
          gateways.push(clean);
        }
      }
    }
    const activeGateway = typeof parsed.activeGateway === "string" && isValidGatewayIdFormat(parsed.activeGateway) ? parsed.activeGateway : null;
    return { activeGateway, credentials, validatedAt, gateways };
  }
  if (parsed.consumerKey && parsed.consumerSecret) {
    return {
      activeGateway: null,
      credentials: {
        pesapal: { consumerKey: parsed.consumerKey, consumerSecret: parsed.consumerSecret, mode: "live" }
      },
      validatedAt: {},
      gateways: []
    };
  }
  return { activeGateway: null, credentials: {}, validatedAt: {}, gateways: [] };
}
function decryptStore(payload) {
  const wrapped = JSON.parse(payload);
  if (wrapped.version !== 1 || !wrapped.iv || !wrapped.tag || !wrapped.data) {
    throw new Error("Stored payment credentials have an unsupported format.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(wrapped.iv, "base64"));
  decipher.setAAD(GATEWAY_AAD);
  decipher.setAuthTag(Buffer.from(wrapped.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(wrapped.data, "base64")), decipher.final()]).toString("utf8");
  return normalizeStore(JSON.parse(plain));
}
function encryptGatewaySecretEnvelope(gatewayId, credentials) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(GATEWAY_SECRET_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
  return {
    id: gatewayId,
    algorithm: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64")
  };
}
function decryptGatewaySecretEnvelope(envelope) {
  try {
    if (envelope.algorithm !== "aes-256-gcm" || !envelope.iv || !envelope.tag || !envelope.data) {
      return null;
    }
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(envelope.iv, "base64"));
    decipher.setAAD(GATEWAY_SECRET_AAD);
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, "base64")),
      decipher.final()
    ]).toString("utf8");
    const parsed = JSON.parse(plain);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === "string")
    );
  } catch {
    return null;
  }
}
var memoryStoreFallback = {
  activeGateway: null,
  credentials: {},
  validatedAt: {},
  gateways: []
};
async function readGatewayStore() {
  const config = getSupabaseServiceConfig();
  if (!config) {
    try {
      if (fs.existsSync(VAULT_FILE)) {
        const raw = fs.readFileSync(VAULT_FILE, "utf8");
        if (raw.trim()) {
          const decrypted = decryptStore(raw);
          memoryStoreFallback = decrypted;
          return {
            activeGateway: decrypted.activeGateway,
            credentials: { ...decrypted.credentials },
            validatedAt: { ...decrypted.validatedAt },
            gateways: decrypted.gateways.map((g) => ({ ...g }))
          };
        }
      }
    } catch {
    }
    return {
      activeGateway: memoryStoreFallback.activeGateway,
      credentials: { ...memoryStoreFallback.credentials },
      validatedAt: { ...memoryStoreFallback.validatedAt },
      gateways: memoryStoreFallback.gateways.map((g) => ({ ...g }))
    };
  }
  const url = new URL("/rest/v1/payment_gateway_secrets", config.url);
  url.searchParams.set("provider", `eq.${GATEWAY_ROW_PROVIDER}`);
  url.searchParams.set("select", "encrypted_credentials");
  url.searchParams.set("limit", "1");
  const response = await fetch(url, {
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(5e3)
  });
  if (!response.ok) throw new Error("Unable to read secure payment settings.");
  const rows = await response.json();
  const payload = rows[0]?.encrypted_credentials;
  return payload ? decryptStore(payload) : { activeGateway: null, credentials: {}, validatedAt: {}, gateways: [] };
}
async function writeGatewayStore(store, updatedBy) {
  const normalized = normalizeStore(store);
  const config = getSupabaseServiceConfig();
  if (!config) {
    memoryStoreFallback = normalized;
    try {
      fs.mkdirSync(VAULT_DIR, { recursive: true });
      fs.writeFileSync(VAULT_FILE, encryptStore(normalized), { mode: 384 });
    } catch {
    }
    return;
  }
  const url = new URL("/rest/v1/payment_gateway_secrets?on_conflict=provider", config.url);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    },
    body: JSON.stringify({
      provider: GATEWAY_ROW_PROVIDER,
      encrypted_credentials: encryptStore(normalized),
      updated_by: updatedBy,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    }),
    signal: AbortSignal.timeout(6e3)
  });
  if (!response.ok) throw new Error("Unable to save gateway credentials securely.");
}
function hasConfiguredGatewayCredentials(store) {
  for (const id of Object.keys(store.credentials)) {
    if (store.credentials[id] && store.validatedAt[id]) {
      return true;
    }
  }
  return false;
}
function isInitialGatewaySetupUnlocked(store, firestoreActiveGatewayId) {
  if (hasConfiguredGatewayCredentials(store)) return false;
  if (typeof firestoreActiveGatewayId === "string") {
    const clean = firestoreActiveGatewayId.trim();
    if (clean === "pesapal" || clean === "airtel" || clean === "mtn" || clean === "pesajet") {
      return false;
    }
    if (store.gateways.some((g) => g.id === clean)) {
      return false;
    }
  }
  return true;
}
function resolveGatewayDefinition(providerId, extraGateways) {
  return BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === providerId) || extraGateways?.find((gateway) => gateway.id === providerId);
}
function normalizeGatewayCredentials(credentials, gatewayDef) {
  const normalized = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value === "string") {
      normalized[key] = value.trim();
    }
  }
  const hasEnvField = gatewayDef?.fields.some((field) => field.type === "environment") ?? true;
  if (hasEnvField && !normalized.mode) {
    normalized.mode = "live";
  }
  return normalized;
}
function validateCredentials(provider, credentials, gatewayDef) {
  const isCustom = gatewayDef?.kind === "custom" && Boolean(gatewayDef.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error("This payment gateway is not supported.");
  }
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== "string") throw new Error("Credential values must be text.");
    if (value.length > 2048) throw new Error(`Credential field ${key} is too long.`);
  }
  if (isCustom && gatewayDef) {
    const missing = gatewayDef.fields.filter(
      (field) => field.type !== "environment" && !field.optional && !credentials[field.id]?.trim()
    );
    if (missing.length) {
      throw new Error(`Complete required credential field: ${missing[0].label}.`);
    }
  } else if (isPresetProviderId(provider)) {
    const requiredFields = GATEWAY_FIELDS[provider];
    const missing = requiredFields.filter((field) => !credentials[field]?.trim());
    if (missing.length) throw new Error("Complete every required credential field.");
  }
  if (credentials.mode && !["live", "sandbox"].includes(credentials.mode)) {
    throw new Error("Choose either live or sandbox mode.");
  }
}
function safeCheckoutRedirect(provider, rawUrl, gatewayDef) {
  if (typeof rawUrl !== "string") throw new Error(`${provider} did not return a checkout URL.`);
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${provider} returned an invalid checkout URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  if (provider === "pesapal") {
    const allowed = host === "pesapal.com" || host.endsWith(".pesapal.com");
    if (!allowed) {
      throw new Error(`${provider} returned an unsafe checkout URL.`);
    }
  } else if (gatewayDef?.kind === "custom" && isBlockedPrivateHost(host)) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  return parsed.toString();
}
function pesapalBase(mode) {
  return mode === "sandbox" ? "https://cybqa.pesapal.com/pesapalv3" : "https://pay.pesapal.com/v3";
}
async function jsonRequest(url, init) {
  const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(12e3) });
  const text = await response.text();
  let data = {};
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed;
    }
  } catch {
    const trimmed = text.trim();
    if (!response.ok && trimmed) {
      data = { _rawErrorText: trimmed.slice(0, 240) };
    }
  }
  return { response, data };
}
function providerError(provider, status, data) {
  const code = data.error?.code || data.code || data.error_code;
  if (provider === "pesapal" && code === "invalid_consumer_key_or_secret_provided") {
    return new Error("Pesapal rejected the consumer key or secret. Confirm both keys belong to the selected live or sandbox account.");
  }
  const errorArrayMessage = Array.isArray(data.errors) ? data.errors.map(
    (item) => typeof item === "string" ? item : item && typeof item === "object" && typeof item.message === "string" ? item.message : ""
  ).filter(Boolean).join("; ") : "";
  const rawErrorString = typeof data.error === "string" ? data.error.trim() : "";
  const rawMessageString = typeof data.message === "string" ? data.message.trim() : "";
  const messageArrayString = Array.isArray(data.message) ? data.message.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean).join("; ") : "";
  const detailedMessage = rawMessageString || messageArrayString;
  const isGenericHttpErrorPhrase = /^(bad request|unauthorized|forbidden|not found|internal server error|conflict|unprocessable entity)$/i.test(
    rawErrorString
  );
  const combinedErrorAndMessage = rawErrorString && detailedMessage && rawErrorString !== detailedMessage && /^[A-Z0-9_:-]+$/.test(rawErrorString) ? `${rawErrorString} (${detailedMessage})` : "";
  const message = data.error?.message || combinedErrorAndMessage || (isGenericHttpErrorPhrase && detailedMessage ? detailedMessage : "") || detailedMessage || rawErrorString || data.error_description || data.details || errorArrayMessage || (typeof data._rawErrorText === "string" ? data._rawErrorText : "");
  const safeMessage = message ? String(message).replace(/\s+/g, " ").trim().slice(0, 200) : "";
  const formatted = safeMessage ? `${provider} request failed (HTTP ${status}): ${safeMessage}` : `${provider} request failed (HTTP ${status}${code ? `; ${code}` : ""}).`;
  const combined = `${String(code || "")} ${safeMessage}`;
  if (/exceed(?:s|ed)?\s+(?:the\s+)?(?:transaction\s+|single\s+)?limit|amount[_\s-]*(?:exceeds|above|over)[_\s-]*limit|limit[_\s-]*exceeded|maximum\s+(?:transaction\s+)?amount/i.test(
    combined
  )) {
    return new GatewayAmountLimitError(provider, formatted);
  }
  return new Error(formatted);
}
async function pesapalAccessToken(credentials) {
  const base = pesapalBase(credentials.mode);
  const { response, data } = await jsonRequest(`${base}/api/Auth/RequestToken`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ consumer_key: credentials.consumerKey, consumer_secret: credentials.consumerSecret })
  });
  if (!response.ok || !data.token) throw providerError("pesapal", response.status, data);
  return String(data.token);
}
function airtelBase(mode) {
  return mode === "sandbox" ? "https://openapiuat.airtel.africa" : "https://openapi.airtel.africa";
}
function normalizeAirtelCountry(raw) {
  const cleaned = (raw || "UG").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) ? cleaned : "UG";
}
function normalizeAirtelMsisdn(phone, country) {
  const digits = phone.replace(/\D/g, "");
  if (country === "UG") {
    if (/^256(7\d{8}|39\d{7})$/.test(digits)) return digits.slice(3);
    if (/^0(7\d{8}|39\d{7})$/.test(digits)) return digits.slice(1);
    if (/^(7\d{8}|39\d{7})$/.test(digits)) return digits;
    throw new Error("Enter a valid Airtel Money Uganda phone number (e.g. 0751 234 567 or 0701 234 567).");
  }
  if (digits.length < 7 || digits.length > 15) {
    throw new Error("Enter a valid mobile money phone number.");
  }
  return digits.replace(/^0+/, "");
}
async function airtelAccessToken(credentials) {
  const base = airtelBase(credentials.mode);
  const { response, data } = await jsonRequest(`${base}/auth/oauth2/token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: "client_credentials"
    })
  });
  const token = data.access_token || data.data?.access_token;
  if (!response.ok || !token) {
    throw providerError("airtel", response.status, data);
  }
  return String(token);
}
function mtnBase(mode, apiBaseUrl) {
  const override = (apiBaseUrl || "").trim().replace(/\/+$/, "");
  if (override) {
    let parsed;
    try {
      parsed = new URL(override);
    } catch {
      throw new Error("MTN MoMo API Base URL override must be a valid https:// URL.");
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost = host === "mtn.com" || host.endsWith(".mtn.com") || host === "momo.africa" || host.endsWith(".momo.africa");
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !isAllowedHost) {
      throw new Error("MTN MoMo API Base URL override must be an https:// MTN host (*.mtn.com or *.momo.africa).");
    }
    return override;
  }
  return mode === "sandbox" ? "https://sandbox.momodeveloper.mtn.com" : "https://proxy.momoapi.mtn.com";
}
function mtnTargetEnvironment(mode, customTarget) {
  if (mode === "sandbox") return "sandbox";
  const cleaned = (customTarget || "").trim();
  return cleaned && /^[a-z0-9_-]{2,40}$/i.test(cleaned) ? cleaned : "mtnuganda";
}
function mtnCurrencyForMode(mode, requestedCurrency) {
  if (mode === "sandbox") return "EUR";
  return normalizePaymentCurrency(requestedCurrency || "UGX");
}
function normalizeMtnUgandaMsisdn(phone) {
  const digits = phone.replace(/\D/g, "");
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return digits;
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `256${digits.slice(1)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `256${digits}`;
  throw new Error("Enter a valid MTN MoMo Uganda phone number (e.g. 0771 234 567 or 0781 234 567).");
}
function hasMtnDisbursementCredentials(credentials) {
  if (!credentials) return false;
  const subKey = (credentials.disbursementSubscriptionKey || "").trim();
  const apiUser = (credentials.disbursementApiUser || credentials.apiUser || "").trim();
  const apiKey = (credentials.disbursementApiKey || credentials.apiKey || "").trim();
  return Boolean(subKey && apiUser && apiKey);
}
async function mtnAccessToken(product, credentials) {
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const apiUser = product === "disbursement" ? (credentials.disbursementApiUser || credentials.apiUser || "").trim() : (credentials.apiUser || "").trim();
  const apiKey = product === "disbursement" ? (credentials.disbursementApiKey || credentials.apiKey || "").trim() : (credentials.apiKey || "").trim();
  const subscriptionKey = product === "disbursement" ? (credentials.disbursementSubscriptionKey || "").trim() : (credentials.subscriptionKey || "").trim();
  if (!apiUser || !apiKey || !subscriptionKey) {
    throw new Error(
      product === "disbursement" ? "Add your MTN MoMo Disbursement Subscription Key in Admin Settings \u2192 Payment gateways first." : "Complete MTN MoMo Collection API User, API Key, and Subscription Key."
    );
  }
  const basic = Buffer.from(`${apiUser}:${apiKey}`, "utf8").toString("base64");
  const { response, data } = await jsonRequest(`${base}/${product}/token/`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Ocp-Apim-Subscription-Key": subscriptionKey,
      Accept: "application/json",
      "Content-Type": "application/json"
    }
  });
  const token = data.access_token;
  if (!response.ok || !token) {
    const label = product === "disbursement" ? "MTN MoMo Disbursement" : "MTN MoMo Collection";
    throw providerError(label, response.status, data);
  }
  return String(token);
}
function getPesajetResolvedBaseUrl(mode, apiBaseUrl) {
  return pesajetBase(mode, apiBaseUrl);
}
function pesajetBase(_mode, apiBaseUrl) {
  const override = (apiBaseUrl || "").trim().replace(/\/+$/, "");
  if (override) {
    let parsed;
    try {
      parsed = new URL(override);
    } catch {
      throw new Error("PesaJet API Base URL override must be a valid https:// URL.");
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost = host === "pesajet.com" || host.endsWith(".pesajet.com");
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !isAllowedHost) {
      throw new Error("PesaJet API Base URL override must be an https:// PesaJet host (*.pesajet.com).");
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") {
      return host === "api.pesajet.com" ? `${parsed.origin}/v1` : `${parsed.origin}/api/v1`;
    }
    return `${parsed.origin}${cleanPath}`;
  }
  return "https://payments.pesajet.com/api/v1";
}
function normalizePesajetUgandaPhone(phone) {
  const digits = phone.replace(/\D/g, "");
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `+${digits}`;
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits}`;
  throw new Error("Enter a valid Uganda MTN or Airtel phone number (e.g. 0771 234 567 or 0751 234 567).");
}
function sanitizePesajetDescription(raw, fallback) {
  const ascii = String(raw || "").replace(/[\u00B7\u2022\u2013\u2014:|/]+/g, " - ").replace(/[^a-zA-Z0-9 -]/g, " ").replace(/\s*-\s*-\s*/g, " - ").replace(/\s+/g, " ").replace(/^[-\s]+|[-\s]+$/g, "").trim();
  if (!ascii) return fallback;
  return ascii.slice(0, 80).trim() || fallback;
}
function safePesajetCallbackUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal") || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
function extractPesajetReason(payload, rootData) {
  const candidates = [
    payload.failureReason,
    payload.failure_reason,
    payload.reason,
    payload.statusMessage,
    payload.status_message,
    payload.errorDetails,
    payload.details,
    payload.message,
    payload.error,
    rootData?.message,
    rootData?.error,
    rootData?.details
  ];
  const collected = [];
  for (const raw of candidates) {
    const clean = sanitizeFailureReason(raw);
    if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      collected.push(clean);
    }
  }
  const errorArrays = [payload.errors, rootData?.errors];
  for (const arr of errorArrays) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr.slice(0, 3)) {
      const clean = sanitizeFailureReason(item);
      if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        collected.push(clean);
      }
    }
  }
  if (collected.length === 0) return null;
  const first = collected[0];
  const isBareCode = /^[A-Z][A-Z0-9_]{2,48}$/.test(first);
  if (isBareCode && collected.length > 1) {
    return `${first} - ${collected[1]}`.slice(0, 220);
  }
  return first;
}
function resolvePesajetNetwork(phone, network) {
  const digits = phone.replace(/\D/g, "");
  const localPrefix = digits.startsWith("256") ? digits.slice(3, 5) : digits.startsWith("0") ? digits.slice(1, 3) : digits.slice(0, 2);
  if (["70", "74", "75"].includes(localPrefix)) return "airtel";
  if (["76", "77", "78", "79", "39"].includes(localPrefix)) return "mtn";
  if (network === "mtn" || network === "airtel") return network;
  return "mtn";
}
function pesajetApiKeyCandidates(credentials, preferSecretKey = false) {
  const publicKey = (credentials.publicKey || "").trim();
  const secretKey = (credentials.secretKey || "").trim();
  const apiKey = (credentials.apiKey || "").trim();
  const keys = (preferSecretKey ? [secretKey, apiKey, publicKey] : [publicKey, secretKey, apiKey]).filter(Boolean);
  return [...new Set(keys)];
}
function pesajetHeaders(credentials, extra, apiKeyOverride, authStyle = "x-api-key") {
  const apiKey = (apiKeyOverride ?? pesajetApiKeyCandidates(credentials)[0] ?? "").trim();
  if (!apiKey) {
    throw new Error("PesaJet API key is required.");
  }
  const authHeader = authStyle === "bearer" ? { Authorization: `Bearer ${apiKey}` } : { "X-API-Key": apiKey };
  return {
    ...authHeader,
    Accept: "application/json",
    "Content-Type": "application/json",
    ...extra
  };
}
async function pesajetRequest(credentials, url, init, options) {
  const candidates = pesajetApiKeyCandidates(credentials, options?.preferSecretKey === true);
  if (candidates.length === 0) {
    throw new Error("PesaJet API key is required.");
  }
  const attempts = [];
  for (const key of candidates) {
    attempts.push({ key, style: "x-api-key" });
  }
  for (const key of candidates) {
    attempts.push({ key, style: "bearer" });
  }
  let lastResult = await jsonRequest(url, {
    ...init,
    headers: pesajetHeaders(credentials, init.headers, attempts[0].key, attempts[0].style)
  });
  if (lastResult.response.status !== 401 && lastResult.response.status !== 403) {
    return lastResult;
  }
  for (let i = 1; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    const nextResult = await jsonRequest(url, {
      ...init,
      headers: pesajetHeaders(credentials, init.headers, attempt.key, attempt.style)
    });
    lastResult = nextResult;
    if (nextResult.response.status !== 401 && nextResult.response.status !== 403) {
      return nextResult;
    }
  }
  return lastResult;
}
function hasPesajetDisbursementCredentials(credentials) {
  if (!credentials) return false;
  return Boolean(credentials.secretKey?.trim() || credentials.apiKey?.trim());
}
function timingSafeHexEquals(receivedHex, expectedHex) {
  try {
    const a = Buffer.from(receivedHex, "hex");
    const b = Buffer.from(expectedHex, "hex");
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
function verifyPesajetWebhookSignature(rawBody, signatureHeader, webhookSecret, timestampHeader) {
  const secret = (webhookSecret || "").trim();
  if (!secret) return false;
  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
  let sigCandidate = (signatureHeader || "").trim();
  let sdkCanonicalPayload = null;
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      if (!sigCandidate && typeof parsed.signature === "string") {
        sigCandidate = parsed.signature.trim();
      }
      const { signature: _omitted, ...cleanPayload } = parsed;
      sdkCanonicalPayload = JSON.stringify(cleanPayload);
    }
  } catch {
    sdkCanonicalPayload = null;
  }
  let headerTimestamp = (timestampHeader || "").trim();
  const hexCandidates = [];
  if (sigCandidate.includes("=") && /[,;]/.test(sigCandidate)) {
    const parts = sigCandidate.split(/[,;]/);
    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const k = part.slice(0, eq).trim().toLowerCase();
      const v = part.slice(eq + 1).trim();
      if (k === "t" || k === "timestamp") {
        if (!headerTimestamp && /^\d{9,16}$/.test(v)) headerTimestamp = v;
      } else if ((k === "v1" || k === "sha256" || k === "sig" || k === "signature") && /^[a-fA-F0-9]{64}$/.test(v)) {
        hexCandidates.push(v.toLowerCase());
      }
    }
  } else {
    const normalizedSig = sigCandidate.replace(/^(sha256|hmac-sha256)=/i, "").trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(normalizedSig)) {
      hexCandidates.push(normalizedSig);
    }
  }
  if (hexCandidates.length === 0) return false;
  const payloadsToCheck = [rawBody];
  if (sdkCanonicalPayload !== null) {
    payloadsToCheck.push(sdkCanonicalPayload);
  }
  if (headerTimestamp && /^\d{9,16}$/.test(headerTimestamp)) {
    payloadsToCheck.push(`${headerTimestamp}.${rawText}`);
  }
  for (const payload of payloadsToCheck) {
    const expectedHex = crypto.createHmac("sha256", secret).update(payload).digest("hex").toLowerCase();
    for (const candidate of hexCandidates) {
      if (timingSafeHexEquals(candidate, expectedHex)) return true;
    }
  }
  return false;
}
function mapPesajetStatus(rawStatus) {
  const upper = String(rawStatus || "").trim().toUpperCase();
  if ([
    "SUCCESS",
    "SUCCEEDED",
    "SUCCESSFUL",
    "COMPLETED",
    "COMPLETE",
    "CONFIRMED",
    "APPROVED",
    "VERIFIED",
    "PAID",
    "SETTLED",
    "TS"
  ].includes(upper)) {
    return { verified: true, status: "COMPLETED" };
  }
  if ([
    "FAILED",
    "FAILURE",
    "DECLINED",
    "REJECTED",
    "CANCELLED",
    "CANCELED",
    "UNSUCCESSFUL",
    "ABORTED",
    "ERROR",
    "VOIDED",
    "EXPIRED",
    "TIMEOUT",
    "TF",
    "REVERSED",
    "INSUFFICIENT_FUNDS",
    "INSUFFICIENT_BALANCE",
    "LOW_BALANCE",
    "NOT_ENOUGH_FUNDS"
  ].includes(upper)) {
    return { verified: false, status: "FAILED" };
  }
  return { verified: false, status: "PENDING" };
}
function extractPesajetPayload(data) {
  for (const key of ["data", "result", "response", "payload"]) {
    const candidate = data[key];
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const inner = candidate;
      if (inner.payment && typeof inner.payment === "object" && !Array.isArray(inner.payment)) {
        return inner.payment;
      }
      if (inner.transaction && typeof inner.transaction === "object" && !Array.isArray(inner.transaction)) {
        return inner.transaction;
      }
      return inner;
    }
  }
  if (data.payment && typeof data.payment === "object" && !Array.isArray(data.payment)) {
    return data.payment;
  }
  if (data.transaction && typeof data.transaction === "object" && !Array.isArray(data.transaction)) {
    return data.transaction;
  }
  return data;
}
function collectPesajetReferences(payload, fallback) {
  const rawList = [
    payload.reference,
    payload.externalReference,
    payload.external_reference,
    payload.merchantReference,
    payload.merchant_reference,
    payload.transactionId,
    payload.transaction_id,
    payload.id,
    payload.providerReference,
    payload.provider_reference,
    fallback
  ];
  const unique = [];
  for (const item of rawList) {
    if (typeof item === "string" && item.trim()) {
      const clean = item.trim();
      if (!unique.includes(clean)) unique.push(clean);
    } else if (typeof item === "number" && Number.isFinite(item)) {
      const clean = String(item);
      if (!unique.includes(clean)) unique.push(clean);
    }
  }
  return unique;
}
function safeDotPathGet(obj, pathExpr) {
  const clean = pathExpr.trim();
  if (!clean) return void 0;
  const parts = clean.split(".").filter(Boolean);
  let current = obj;
  for (const part of parts) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") {
      return void 0;
    }
    if (current === null || typeof current !== "object") return void 0;
    if (!Object.prototype.hasOwnProperty.call(current, part)) return void 0;
    current = current[part];
  }
  return current;
}
function buildCustomAuthHeaders(cfg, credentials) {
  const primary = (credentials[cfg.credentialField] || "").trim();
  const secondary = cfg.secondaryCredentialField ? (credentials[cfg.secondaryCredentialField] || "").trim() : "";
  if (!primary) throw new Error("Primary gateway credential is missing.");
  if (cfg.authScheme === "x-api-key") {
    return { "X-API-Key": primary };
  }
  if (cfg.authScheme === "basic") {
    const encoded = Buffer.from(`${primary}:${secondary}`, "utf8").toString("base64");
    return { Authorization: `Basic ${encoded}` };
  }
  if (cfg.authScheme === "custom-header") {
    const headerName = cfg.authHeaderName.trim();
    if (!/^[a-zA-Z0-9-]{2,64}$/.test(headerName)) {
      throw new Error("Custom authentication header name is invalid.");
    }
    return { [headerName]: primary };
  }
  return { Authorization: `Bearer ${primary}` };
}
async function customGatewayJsonRequest(rawUrl, init) {
  const validated = await assertSafeCustomGatewayUrl(rawUrl);
  const response = await fetch(validated.toString(), {
    ...init,
    redirect: "manual",
    signal: init.signal ?? AbortSignal.timeout(12e3)
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error("Custom gateway endpoint must not redirect to another URL.");
  }
  const text = await response.text();
  let data = {};
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed;
    }
  } catch {
    const trimmed = text.trim();
    if (!response.ok && trimmed) {
      data = { _rawErrorText: trimmed.slice(0, 240) };
    }
  }
  return { response, data };
}
async function testCustomGatewayCredentials(gatewayDef, credentials) {
  const cfg = gatewayDef.customConfig;
  if (!cfg) throw new Error("Custom gateway configuration is missing.");
  const authHeaders = buildCustomAuthHeaders(cfg, credentials);
  await assertSafeCustomGatewayUrl(cfg.initializeUrl);
  await assertSafeCustomGatewayUrl(cfg.statusUrl.replaceAll("{{reference}}", "health-check-probe"));
  if (cfg.healthUrl) {
    const { response, data } = await customGatewayJsonRequest(cfg.healthUrl, {
      method: "GET",
      headers: { Accept: "application/json", ...authHeaders }
    });
    if (response.status === 401 || response.status === 403 || response.status >= 500) {
      throw providerError(gatewayDef.name, response.status, data);
    }
  }
}
async function probeGatewayCredentials(provider, credentials, gatewayDef) {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  const startedAt = Date.now();
  await testGatewayCredentials(provider, cleanCredentials, resolved);
  return { latencyMs: Math.max(1, Date.now() - startedAt) };
}
async function testGatewayCredentials(provider, credentials, gatewayDef) {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  validateCredentials(provider, cleanCredentials, resolved);
  if (provider === "pesapal") {
    await pesapalAccessToken(cleanCredentials);
    return;
  }
  if (provider === "airtel") {
    await airtelAccessToken(cleanCredentials);
    return;
  }
  if (provider === "mtn") {
    await mtnAccessToken("collection", cleanCredentials);
    if (cleanCredentials.disbursementSubscriptionKey?.trim()) {
      await mtnAccessToken("disbursement", cleanCredentials);
    }
    return;
  }
  if (provider === "pesajet") {
    const base = pesajetBase(cleanCredentials.mode, cleanCredentials.apiBaseUrl);
    const { response, data } = await pesajetRequest(
      cleanCredentials,
      `${base}/payments/preview?amount=1000&provider=mtn&type=COLLECTION`,
      { method: "GET" }
    );
    if (response.ok) {
      return;
    }
    if (response.status === 400 || response.status === 404 || response.status === 405) {
      const probe = await pesajetRequest(
        cleanCredentials,
        `${base}/payments/00000000-0000-0000-0000-000000000000`,
        { method: "GET" }
      );
      const isJsonResponse = typeof probe.data._rawErrorText !== "string";
      if (probe.response.ok || probe.response.status === 404 && isJsonResponse) {
        return;
      }
      if (probe.response.status === 401 || probe.response.status === 403 || probe.response.status >= 500) {
        throw providerError("PesaJet", probe.response.status, probe.data);
      }
    }
    if (response.status === 401 || response.status === 403) {
      const detail = sanitizeFailureReason(data.message) || sanitizeFailureReason(data.error);
      throw new Error(
        `PesaJet rejected the API keys (HTTP ${response.status})${detail ? `: ${detail}` : ""}. Verify your live Public/Secret keys and API Base URL.`
      );
    }
    throw providerError("PesaJet", response.status, data);
  }
  if (resolved?.kind === "custom") {
    await testCustomGatewayCredentials(resolved, cleanCredentials);
    return;
  }
  throw new Error("This payment gateway is not supported.");
}
async function registerPesapalIpn(token, ipnUrl, base) {
  if (cachedPesapalIpn?.url === ipnUrl && cachedPesapalIpn.base === base) return cachedPesapalIpn.id;
  const { response, data } = await jsonRequest(`${base}/api/URLSetup/RegisterIPN`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ url: ipnUrl, ipn_notification_type: "POST" })
  });
  if (!response.ok || !data.ipn_id) throw providerError("pesapal", response.status, data);
  cachedPesapalIpn = { url: ipnUrl, base, id: String(data.ipn_id) };
  return cachedPesapalIpn.id;
}
function toAlphanumericTransactionRef(raw, fallbackPrefix, maxLen = 64) {
  const safePrefix = fallbackPrefix.replace(/[^a-zA-Z0-9]/g, "") || "TX";
  const cleaned = String(raw || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, maxLen);
  if (cleaned) return cleaned;
  return `${safePrefix}${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`.slice(0, maxLen);
}
function doesStatusMatchOrderReference(order, status) {
  const candidateRefs = /* @__PURE__ */ new Set();
  if (typeof status.reference === "string" && status.reference.trim()) {
    candidateRefs.add(status.reference.trim());
  }
  if (Array.isArray(status.alternateReferences)) {
    for (const ref of status.alternateReferences) {
      if (typeof ref === "string" && ref.trim()) candidateRefs.add(ref.trim());
    }
  }
  if (candidateRefs.has(order.reference)) return true;
  if (order.providerReference && candidateRefs.has(order.providerReference)) return true;
  if (order.provider === "airtel" || order.provider === "pesajet") {
    const maxLen = order.provider === "airtel" ? 32 : 64;
    const normalizedOrderRef = String(order.reference || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, maxLen);
    if (normalizedOrderRef.length >= 6 && candidateRefs.has(normalizedOrderRef)) {
      return true;
    }
  }
  return false;
}
async function startGatewayPayment(input) {
  const { provider, gateway, credentials, email, displayName, phone, network, reference, callbackUrl, ipnUrl } = input;
  const resolved = gateway || resolveGatewayDefinition(provider);
  const isCustom = resolved?.kind === "custom" && Boolean(resolved.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error("This payment gateway is not supported.");
  }
  const amountValue = normalizePaymentAmount(input.amountUgx);
  const currency = normalizePaymentCurrency(input.currency);
  const description = (input.description || `wanluomovies ${amountValue} ${currency} payment`).trim().slice(0, 100);
  const mode = credentials.mode;
  const rawPhoneDigits = (phone || "").trim().replace(/\D/g, "").slice(0, 20);
  const cleanPhoneNumber = /^256(7\d{8}|39\d{7})$/.test(rawPhoneDigits) ? `0${rawPhoneDigits.slice(3)}` : /^(7\d{8}|39\d{7})$/.test(rawPhoneDigits) ? `0${rawPhoneDigits}` : rawPhoneDigits;
  if (provider === "airtel") {
    const country = normalizeAirtelCountry(credentials.country);
    const airtelCurrency = normalizePaymentCurrency(credentials.currency || currency);
    if (!phone || !phone.trim()) {
      throw new Error("Enter your Airtel Money phone number to approve payment.");
    }
    const msisdn = normalizeAirtelMsisdn(phone, country);
    const base2 = airtelBase(mode);
    const token2 = await airtelAccessToken(credentials);
    const txnId = toAlphanumericTransactionRef(reference, "WL", 32);
    const { response: response2, data: data2 } = await jsonRequest(`${base2}/merchant/v1/payments/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token2}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Country": country,
        "X-Currency": airtelCurrency
      },
      body: JSON.stringify({
        reference: description.slice(0, 64),
        subscriber: {
          country,
          currency: airtelCurrency,
          msisdn
        },
        transaction: {
          amount: amountValue,
          country,
          currency: airtelCurrency,
          id: txnId
        }
      })
    });
    const statusObj = data2.status && typeof data2.status === "object" ? data2.status : {};
    const success = statusObj.success !== false;
    const providerTxId = typeof data2.data?.transaction?.id === "string" && data2.data.transaction.id.trim() ? data2.data.transaction.id.trim() : txnId;
    if (!response2.ok || !success) {
      const msg = typeof statusObj.message === "string" && statusObj.message.trim() ? statusObj.message.trim() : "";
      throw providerError("airtel", response2.status, msg ? { ...data2, message: msg } : data2);
    }
    return {
      providerReference: providerTxId,
      mode: "push"
    };
  }
  if (provider === "mtn") {
    if (!phone || !phone.trim()) {
      throw new Error("Enter your MTN MoMo phone number to approve payment.");
    }
    const msisdn = normalizeMtnUgandaMsisdn(phone);
    const mtnCurrency = mtnCurrencyForMode(mode, currency);
    const base2 = mtnBase(mode, credentials.apiBaseUrl);
    const targetEnv = mtnTargetEnvironment(mode, credentials.targetEnvironment);
    const token2 = await mtnAccessToken("collection", credentials);
    const referenceId = crypto.randomUUID();
    const externalId = reference.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || referenceId;
    const { response: response2, data: data2 } = await jsonRequest(`${base2}/collection/v1_0/requesttopay`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token2}`,
        "X-Reference-Id": referenceId,
        "X-Target-Environment": targetEnv,
        "Ocp-Apim-Subscription-Key": (credentials.subscriptionKey || "").trim(),
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: String(Math.round(amountValue)),
        currency: mtnCurrency,
        externalId,
        payer: {
          partyIdType: "MSISDN",
          partyId: msisdn
        },
        payerMessage: description.slice(0, 80) || "Subscription payment",
        payeeNote: externalId.slice(0, 80)
      })
    });
    if (response2.status !== 202 && !response2.ok) {
      throw providerError("MTN MoMo", response2.status, data2);
    }
    return {
      providerReference: referenceId,
      mode: "push"
    };
  }
  if (provider === "pesajet") {
    if (!phone || !phone.trim()) {
      throw new Error("Enter your MTN MoMo or Airtel Money phone number to approve payment.");
    }
    const phoneNumber = normalizePesajetUgandaPhone(phone);
    const resolvedNetwork = resolvePesajetNetwork(phone, network);
    const base2 = pesajetBase(mode, credentials.apiBaseUrl);
    const externalRef = toAlphanumericTransactionRef(reference, "PJ", 64);
    const safeDescription = sanitizePesajetDescription(description, "Wanluomovies payment");
    const safeCallbackUrl = safePesajetCallbackUrl(ipnUrl);
    const { response: response2, data: data2 } = await pesajetRequest(credentials, `${base2}/payments`, {
      method: "POST",
      headers: {
        "Idempotency-Key": externalRef
      },
      body: JSON.stringify({
        type: "COLLECTION",
        amount: Math.round(amountValue),
        currency,
        phoneNumber,
        provider: resolvedNetwork,
        reference: externalRef,
        description: safeDescription,
        ...safeCallbackUrl ? { metadata: { callbackUrl: safeCallbackUrl } } : {}
      })
    });
    if (!response2.ok) {
      throw providerError("PesaJet", response2.status, data2);
    }
    const payload = extractPesajetPayload(data2);
    const providerRefRaw = payload.transactionId ?? payload.id ?? payload.transaction_id ?? payload.reference ?? externalRef;
    const providerReference = String(providerRefRaw || externalRef).trim();
    return {
      providerReference,
      mode: "push"
    };
  }
  if (isCustom && resolved?.customConfig) {
    const cfg = resolved.customConfig;
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const { response: response2, data: data2 } = await customGatewayJsonRequest(cfg.initializeUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...authHeaders
      },
      body: JSON.stringify({
        reference,
        amount: amountValue,
        currency,
        description,
        email,
        name: displayName,
        ...cleanPhoneNumber ? { phone: cleanPhoneNumber, msisdn: cleanPhoneNumber } : {},
        ...network ? { network } : {},
        callback_url: callbackUrl,
        webhook_url: ipnUrl
      })
    });
    if (!response2.ok) {
      throw providerError(resolved.name, response2.status, data2);
    }
    const rawRef = cfg.referencePath ? safeDotPathGet(data2, cfg.referencePath) : void 0;
    const providerReference = typeof rawRef === "string" && rawRef.trim() ? rawRef.trim() : typeof rawRef === "number" ? String(rawRef) : reference;
    if (resolved.checkoutMode === "redirect") {
      const rawRedirect = cfg.redirectUrlPath ? safeDotPathGet(data2, cfg.redirectUrlPath) : void 0;
      return {
        providerReference,
        redirectUrl: safeCheckoutRedirect(resolved.name, rawRedirect, resolved),
        mode: "redirect"
      };
    }
    return {
      providerReference,
      mode: "push"
    };
  }
  const base = pesapalBase(mode);
  const token = await pesapalAccessToken(credentials);
  const notificationId = await registerPesapalIpn(token, ipnUrl, base);
  const names = displayName.trim().split(/\s+/);
  const { response, data } = await jsonRequest(`${base}/api/Transactions/SubmitOrderRequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      id: reference,
      currency,
      amount: amountValue,
      description,
      callback_url: callbackUrl,
      notification_id: notificationId,
      billing_address: {
        email_address: email,
        ...cleanPhoneNumber ? { phone_number: cleanPhoneNumber } : {},
        country_code: "UG",
        first_name: names[0] || "Member",
        last_name: names.slice(1).join(" ") || "User",
        city: "Kampala"
      }
    })
  });
  if (!response.ok || !data.order_tracking_id || !data.redirect_url) {
    throw providerError(provider, response.status, data);
  }
  return {
    providerReference: String(data.order_tracking_id),
    redirectUrl: safeCheckoutRedirect(provider, data.redirect_url, resolved),
    mode: "redirect"
  };
}
var STANDARD_TRANCHE_CANDIDATES = [
  5e7,
  1e7,
  5e6,
  25e5,
  1e6,
  5e5,
  25e4,
  1e5,
  5e4,
  1e4,
  5e3,
  1e3,
  500,
  100,
  50,
  10,
  5,
  1,
  0.5,
  0.1,
  0.01
];
var cachedGatewayMaxAmounts = /* @__PURE__ */ new Map();
function getGatewayLimitCacheKey(provider, currency, credentials) {
  const credHash = crypto.createHash("sha256").update(JSON.stringify(credentials)).digest("hex").slice(0, 12);
  return `${provider}:${currency}:${credentials.mode || "live"}:${credHash}`;
}
async function probeAndStartGatewayPayment(options) {
  const requestedAmount = normalizePaymentAmount(options.requestedAmount);
  const currency = normalizePaymentCurrency(options.currency);
  const cacheKey = getGatewayLimitCacheKey(options.provider, currency, options.credentials);
  const cachedMax = cachedGatewayMaxAmounts.get(cacheKey);
  if (cachedMax && cachedMax > 0 && cachedMax < requestedAmount) {
    const attempt = options.buildAttempt(cachedMax);
    try {
      const started = await startGatewayPayment(attempt.input);
      return {
        started,
        context: attempt.context,
        requestedAmount,
        trancheAmount: cachedMax,
        maxTrancheAmount: cachedMax,
        wasSplit: true
      };
    } catch (err) {
      if (!isGatewayAmountLimitError(err)) throw err;
      cachedGatewayMaxAmounts.delete(cacheKey);
    }
  }
  const initialAttempt = options.buildAttempt(requestedAmount);
  try {
    const started = await startGatewayPayment(initialAttempt.input);
    return {
      started,
      context: initialAttempt.context,
      requestedAmount,
      trancheAmount: requestedAmount,
      maxTrancheAmount: null,
      wasSplit: false
    };
  } catch (err) {
    if (!isGatewayAmountLimitError(err)) throw err;
    const candidates = [];
    for (const candidate of STANDARD_TRANCHE_CANDIDATES) {
      if (candidate < requestedAmount && (!cachedMax || candidate < cachedMax)) {
        candidates.push(candidate);
      }
    }
    const halved = Math.round(requestedAmount / 2 * 100) / 100;
    if (halved >= 0.01 && halved < requestedAmount && !candidates.includes(halved)) {
      const firstStandard = candidates[0] ?? 0;
      if (halved > firstStandard) {
        candidates.unshift(halved);
      }
    }
    let lastLimitError = err;
    for (const candidate of candidates.slice(0, 14)) {
      const attempt = options.buildAttempt(candidate);
      try {
        const started = await startGatewayPayment(attempt.input);
        cachedGatewayMaxAmounts.set(cacheKey, candidate);
        return {
          started,
          context: attempt.context,
          requestedAmount,
          trancheAmount: candidate,
          maxTrancheAmount: candidate,
          wasSplit: true
        };
      } catch (probeErr) {
        if (!isGatewayAmountLimitError(probeErr)) {
          throw probeErr;
        }
        lastLimitError = probeErr;
      }
    }
    throw lastLimitError;
  }
}
async function queryGatewayPayment(provider, credentials, providerReference, gatewayDef, fallbackReference) {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const isCustom = resolved?.kind === "custom" && Boolean(resolved.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error("This payment gateway is not supported.");
  }
  if (provider === "airtel") {
    const country = normalizeAirtelCountry(credentials.country);
    const currency = normalizePaymentCurrency(credentials.currency);
    const base2 = airtelBase(credentials.mode);
    const token2 = await airtelAccessToken(credentials);
    const { response: response2, data: data2 } = await jsonRequest(
      `${base2}/standard/v1/payments/${encodeURIComponent(providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${token2}`,
          Accept: "application/json",
          "X-Country": country,
          "X-Currency": currency
        }
      }
    );
    if (!response2.ok) {
      if ([404, 409].includes(response2.status)) {
        return { verified: false, status: "PENDING", amount: null, currency: null, reference: null };
      }
      throw providerError("airtel", response2.status, data2);
    }
    const tx = data2.data?.transaction && typeof data2.data.transaction === "object" ? data2.data.transaction : {};
    const rawStatus = String(tx.status || "").toUpperCase();
    const mappedStatus = rawStatus === "TS" ? "COMPLETED" : rawStatus === "TF" ? "FAILED" : rawStatus === "TA" || rawStatus === "TIP" || !rawStatus ? "PENDING" : rawStatus;
    const rawAmount = tx.amount;
    const parsedAmount = rawAmount !== void 0 && rawAmount !== null ? Number(rawAmount) : null;
    const txId = typeof tx.id === "string" && tx.id.trim() ? tx.id.trim() : providerReference;
    const airtelReason = rawStatus === "TS" ? null : sanitizeFailureReason(tx.message) || sanitizeFailureReason(
      data2.status && typeof data2.status === "object" ? data2.status.message : null
    );
    return {
      verified: rawStatus === "TS",
      status: mappedStatus,
      amount: parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null,
      currency: typeof tx.currency === "string" && tx.currency.trim() ? tx.currency.trim().toUpperCase() : currency,
      reference: txId,
      ...airtelReason ? { reason: airtelReason } : {}
    };
  }
  if (provider === "mtn") {
    const base2 = mtnBase(credentials.mode, credentials.apiBaseUrl);
    const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
    const token2 = await mtnAccessToken("collection", credentials);
    const { response: response2, data: data2 } = await jsonRequest(
      `${base2}/collection/v1_0/requesttopay/${encodeURIComponent(providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${token2}`,
          "X-Target-Environment": targetEnv,
          "Ocp-Apim-Subscription-Key": (credentials.subscriptionKey || "").trim(),
          Accept: "application/json"
        }
      }
    );
    if (!response2.ok) {
      if ([404, 409].includes(response2.status)) {
        return { verified: false, status: "PENDING", amount: null, currency: null, reference: null };
      }
      throw providerError("MTN MoMo", response2.status, data2);
    }
    const rawStatus = String(data2.status || "").toUpperCase();
    const mappedStatus = rawStatus === "SUCCESSFUL" ? "COMPLETED" : rawStatus === "FAILED" || rawStatus === "REJECTED" || rawStatus === "TIMEOUT" ? "FAILED" : "PENDING";
    const parsedAmount = data2.amount !== void 0 && data2.amount !== null ? Number(data2.amount) : null;
    const rawCurrency = typeof data2.currency === "string" && data2.currency.trim() ? data2.currency.trim().toUpperCase() : "UGX";
    const reportedCurrency = credentials.mode === "sandbox" && rawCurrency === "EUR" ? "UGX" : rawCurrency;
    const refOut = typeof data2.financialTransactionId === "string" && data2.financialTransactionId.trim() ? data2.financialTransactionId.trim() : providerReference;
    const mtnReason = rawStatus === "SUCCESSFUL" ? null : sanitizeFailureReason(data2.reason);
    return {
      verified: rawStatus === "SUCCESSFUL",
      status: mappedStatus,
      amount: parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null,
      currency: reportedCurrency,
      reference: refOut,
      ...mtnReason ? { reason: mtnReason } : {}
    };
  }
  if (provider === "pesajet") {
    const base2 = pesajetBase(credentials.mode, credentials.apiBaseUrl);
    const lookupRefs = [providerReference];
    if (fallbackReference && fallbackReference.trim() && fallbackReference.trim() !== providerReference.trim()) {
      lookupRefs.push(fallbackReference.trim());
    }
    let response2 = null;
    let data2 = {};
    let matchedLookupRef = providerReference;
    for (const ref of lookupRefs) {
      const attempt = await pesajetRequest(
        credentials,
        `${base2}/payments/${encodeURIComponent(ref)}`,
        { method: "GET" }
      );
      response2 = attempt.response;
      data2 = attempt.data;
      matchedLookupRef = ref;
      if (attempt.response.ok || ![404, 409].includes(attempt.response.status)) {
        break;
      }
    }
    if (!response2 || !response2.ok) {
      if (response2 && [404, 409].includes(response2.status)) {
        return { verified: false, status: "PENDING", amount: null, currency: null, reference: null };
      }
      throw providerError("PesaJet", response2?.status ?? 502, data2);
    }
    const payload = extractPesajetPayload(data2);
    const mapped = mapPesajetStatus(
      payload.status ?? payload.paymentStatus ?? payload.payment_status ?? payload.transactionStatus ?? payload.transaction_status ?? payload.state ?? data2.status
    );
    const parsedAmount = parseFlexibleAmount(
      payload.amount ?? payload.totalAmount ?? payload.total_amount ?? payload.grossAmount ?? payload.gross_amount ?? payload.paidAmount ?? payload.paid_amount ?? data2.amount ?? data2.totalAmount ?? data2.grossAmount ?? data2.paidAmount
    );
    const rawCurrency = typeof payload.currency === "string" && payload.currency.trim() ? payload.currency.trim().toUpperCase() : typeof data2.currency === "string" && data2.currency.trim() ? data2.currency.trim().toUpperCase() : "UGX";
    const allRefs = collectPesajetReferences(payload, matchedLookupRef);
    const refOut = allRefs[0] || providerReference;
    const pesajetReason = mapped.verified ? null : extractPesajetReason(payload, data2);
    return {
      verified: mapped.verified,
      status: mapped.status,
      amount: parsedAmount,
      currency: rawCurrency,
      reference: refOut,
      ...allRefs.length > 0 ? { alternateReferences: allRefs } : {},
      ...pesajetReason ? { reason: pesajetReason } : {}
    };
  }
  if (isCustom && resolved?.customConfig) {
    const cfg = resolved.customConfig;
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const url = cfg.statusUrl.includes("{{reference}}") ? cfg.statusUrl.replaceAll("{{reference}}", encodeURIComponent(providerReference)) : cfg.statusUrl;
    const init = cfg.statusMethod === "POST" ? {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...authHeaders
      },
      body: JSON.stringify({ reference: providerReference })
    } : {
      method: "GET",
      headers: { Accept: "application/json", ...authHeaders }
    };
    const { response: response2, data: data2 } = await customGatewayJsonRequest(url, init);
    if (!response2.ok) {
      if ([404, 409].includes(response2.status)) {
        return { verified: false, status: "PENDING", amount: null, currency: null, reference: null };
      }
      throw providerError(resolved.name, response2.status, data2);
    }
    const rawStatus = cfg.statusPath ? safeDotPathGet(data2, cfg.statusPath) : void 0;
    const statusText = String(rawStatus || "PENDING").trim().toUpperCase();
    const successSet = new Set(
      cfg.successValues.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
    );
    const rawAmount = cfg.amountPath ? safeDotPathGet(data2, cfg.amountPath) : void 0;
    const numAmount = rawAmount !== void 0 && rawAmount !== null ? Number(rawAmount) : null;
    const rawCurrency = cfg.currencyPath ? safeDotPathGet(data2, cfg.currencyPath) : void 0;
    const rawRef = cfg.referencePath ? safeDotPathGet(data2, cfg.referencePath) : void 0;
    const customVerified = successSet.has(statusText);
    const customReason = customVerified ? null : sanitizeFailureReason(data2.reason) || sanitizeFailureReason(data2.failureReason) || sanitizeFailureReason(data2.message) || sanitizeFailureReason(data2.error);
    return {
      verified: customVerified,
      status: statusText || "PENDING",
      amount: numAmount !== null && Number.isFinite(numAmount) ? numAmount : null,
      currency: typeof rawCurrency === "string" && rawCurrency.trim() ? rawCurrency.trim().toUpperCase() : null,
      reference: typeof rawRef === "string" && rawRef.trim() ? rawRef.trim() : typeof rawRef === "number" ? String(rawRef) : null,
      ...customReason ? { reason: customReason } : {}
    };
  }
  const base = pesapalBase(credentials.mode);
  const token = await pesapalAccessToken(credentials);
  const { response, data } = await jsonRequest(
    `${base}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(providerReference)}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } }
  );
  if (!response.ok) {
    if ([404, 409].includes(response.status)) {
      return { verified: false, status: "PENDING", amount: null, currency: null, reference: null };
    }
    throw providerError(provider, response.status, data);
  }
  const description = String(data.payment_status_description || "").toUpperCase();
  const pesapalVerified = data.status_code === 1 || description === "COMPLETED";
  const pesapalReason = pesapalVerified ? null : sanitizeFailureReason(data.description) || sanitizeFailureReason(data.error?.message) || sanitizeFailureReason(data.payment_status_description);
  return {
    verified: pesapalVerified,
    status: description || "PENDING",
    amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
    currency: data.currency || null,
    reference: data.merchant_reference || null,
    ...pesapalReason ? { reason: pesapalReason } : {}
  };
}
function createSignedPaymentOrder(order) {
  const payload = Buffer.from(JSON.stringify(order)).toString("base64url");
  const key = getOrderSigningKey();
  const signature = crypto.createHmac("sha256", key).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
function verifySignedPaymentOrder(token, uid) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) throw new Error("Invalid payment order token.");
  const key = getOrderSigningKey();
  const expected = crypto.createHmac("sha256", key).update(payload).digest();
  let received;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    throw new Error("Invalid payment order token.");
  }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    throw new Error("Invalid payment order token.");
  }
  let order;
  try {
    order = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid payment order token.");
  }
  if (order.version !== 1 || order.uid !== uid && !order.uid.startsWith("guest_") || typeof order.provider !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(order.provider) || typeof order.amountUgx !== "number" || !Number.isFinite(order.amountUgx) || order.amountUgx <= 0 || order.currency !== void 0 && (typeof order.currency !== "string" || !/^[A-Z]{3}$/.test(order.currency)) || order.payerPhone !== void 0 && (typeof order.payerPhone !== "string" || order.payerPhone.length < 7 || order.payerPhone.length > 32 || !/^[0-9+()\- ]{7,32}$/.test(order.payerPhone)) || Date.now() - order.issuedAt > 3 * 24 * 60 * 60 * 1e3) {
    throw new Error("Payment order is expired or does not belong to this account.");
  }
  return order;
}
function isGatewayPaymentVerified(order, status) {
  const expectedCurrency = normalizePaymentCurrency(order.currency);
  const matchesReference = doesStatusMatchOrderReference(order, status);
  return status.verified && status.amount !== null && Number.isFinite(status.amount) && Math.round(status.amount * 100) === Math.round(order.amountUgx * 100) && status.currency?.toUpperCase() === expectedCurrency && matchesReference;
}
function isChosenPlanPaymentVerified(order, status) {
  if (order.planId === "custom-amount") {
    return isGatewayPaymentVerified(order, status);
  }
  const expectedCurrency = normalizePaymentCurrency(order.currency);
  const matchesReference = doesStatusMatchOrderReference(order, status);
  const receivedCurrency = status.currency?.trim().toUpperCase() || "";
  const matchesCurrency = !receivedCurrency || receivedCurrency === expectedCurrency;
  return status.verified && matchesReference && matchesCurrency;
}
function createSignedSplitPaymentSession(session) {
  const fullSession = {
    version: 1,
    kind: "split",
    ...session
  };
  const payload = Buffer.from(JSON.stringify(fullSession)).toString("base64url");
  const key = getOrderSigningKey();
  const signature = crypto.createHmac("sha256", key).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
function verifySignedSplitPaymentSession(token, uid) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) throw new Error("Invalid split payment token.");
  const key = getOrderSigningKey();
  const expected = crypto.createHmac("sha256", key).update(payload).digest();
  let received;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    throw new Error("Invalid split payment token.");
  }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    throw new Error("Invalid split payment token.");
  }
  let session;
  try {
    session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid split payment token.");
  }
  if (session.version !== 1 || session.kind !== "split" || session.uid !== uid && !session.uid.startsWith("guest_") || typeof session.provider !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(session.provider) || typeof session.totalAmount !== "number" || !Number.isFinite(session.totalAmount) || session.totalAmount <= 0 || typeof session.paidAmount !== "number" || !Number.isFinite(session.paidAmount) || session.paidAmount < 0 || typeof session.maxTrancheAmount !== "number" || !Number.isFinite(session.maxTrancheAmount) || session.maxTrancheAmount <= 0 || typeof session.currency !== "string" || !/^[A-Z]{3}$/.test(session.currency) || !Array.isArray(session.completedPaymentIds) || Date.now() - session.issuedAt > 3 * 24 * 60 * 60 * 1e3) {
    throw new Error("Split payment session is expired or does not belong to this account.");
  }
  return session;
}
async function initiateMtnDisbursement(credentials, params) {
  const msisdn = normalizeMtnUgandaMsisdn(params.phone);
  const cleanAmount = Math.round(Number(params.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 100) {
    throw new Error("Disbursement amount must be at least 100 UGX.");
  }
  const currency = mtnCurrencyForMode(credentials.mode, "UGX");
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
  const token = await mtnAccessToken("disbursement", credentials);
  const { response, data } = await jsonRequest(`${base}/disbursement/v1_0/transfer`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Reference-Id": params.referenceId,
      "X-Target-Environment": targetEnv,
      "Ocp-Apim-Subscription-Key": (credentials.disbursementSubscriptionKey || "").trim(),
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount: String(cleanAmount),
      currency,
      externalId: params.externalId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || params.referenceId,
      payee: {
        partyIdType: "MSISDN",
        partyId: msisdn
      },
      payerMessage: (params.note || "Commission payout").slice(0, 80),
      payeeNote: (params.note || "Wanluomovies payout").slice(0, 80)
    })
  });
  if (response.status !== 202 && !response.ok) {
    throw providerError("MTN MoMo Disbursement", response.status, data);
  }
  return { referenceId: params.referenceId, status: "PENDING" };
}
async function queryMtnDisbursement(credentials, referenceId) {
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
  const token = await mtnAccessToken("disbursement", credentials);
  const { response, data } = await jsonRequest(
    `${base}/disbursement/v1_0/transfer/${encodeURIComponent(referenceId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Target-Environment": targetEnv,
        "Ocp-Apim-Subscription-Key": (credentials.disbursementSubscriptionKey || "").trim(),
        Accept: "application/json"
      }
    }
  );
  if (!response.ok) {
    if ([404, 409].includes(response.status)) {
      return { status: "PENDING", financialTransactionId: "", reason: "" };
    }
    throw providerError("MTN MoMo Disbursement", response.status, data);
  }
  const raw = String(data.status || "").toUpperCase();
  const status = raw === "SUCCESSFUL" ? "SUCCESSFUL" : raw === "FAILED" || raw === "REJECTED" || raw === "TIMEOUT" ? "FAILED" : "PENDING";
  const finTxId = typeof data.financialTransactionId === "string" ? data.financialTransactionId.trim() : "";
  const reason = typeof data.reason === "string" ? data.reason : data.reason && typeof data.reason === "object" && typeof data.reason.message === "string" ? data.reason.message : "";
  return { status, financialTransactionId: finTxId, reason };
}
async function initiatePesajetDisbursement(credentials, params) {
  const phoneNumber = normalizePesajetUgandaPhone(params.phone);
  const resolvedNetwork = resolvePesajetNetwork(params.phone);
  const cleanAmount = Math.round(Number(params.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 100) {
    throw new Error("Disbursement amount must be at least 100 UGX.");
  }
  const base = pesajetBase(credentials.mode, credentials.apiBaseUrl);
  const reference = toAlphanumericTransactionRef(params.externalId || params.referenceId, "PJD", 64);
  const idempotencyKey = toAlphanumericTransactionRef(params.referenceId, "PJD", 64);
  const { response, data } = await pesajetRequest(
    credentials,
    `${base}/payments`,
    {
      method: "POST",
      headers: {
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify({
        type: "DISBURSEMENT",
        amount: cleanAmount,
        currency: "UGX",
        phoneNumber,
        provider: resolvedNetwork,
        reference,
        description: sanitizePesajetDescription(params.note, "Wanluomovies commission payout")
      })
    },
    { preferSecretKey: true }
  );
  if (!response.ok) {
    throw providerError("PesaJet Disbursement", response.status, data);
  }
  const payload = extractPesajetPayload(data);
  const providerRef = String(payload.transactionId ?? payload.id ?? payload.reference ?? reference).trim();
  return { referenceId: providerRef || params.referenceId, status: "PENDING" };
}
async function queryPesajetDisbursement(credentials, referenceId, fallbackReferenceId) {
  const base = pesajetBase(credentials.mode, credentials.apiBaseUrl);
  const refs = [referenceId];
  if (fallbackReferenceId && fallbackReferenceId.trim() && fallbackReferenceId.trim() !== referenceId.trim()) {
    refs.push(fallbackReferenceId.trim());
  }
  let response = null;
  let data = {};
  for (const ref of refs) {
    const attempt = await pesajetRequest(
      credentials,
      `${base}/payments/${encodeURIComponent(ref)}`,
      { method: "GET" },
      { preferSecretKey: true }
    );
    response = attempt.response;
    data = attempt.data;
    if (attempt.response.ok || ![404, 409].includes(attempt.response.status)) {
      break;
    }
  }
  if (!response || !response.ok) {
    if (response && [404, 409].includes(response.status)) {
      return { status: "PENDING", financialTransactionId: "", reason: "" };
    }
    throw providerError("PesaJet Disbursement", response?.status ?? 502, data);
  }
  const payload = extractPesajetPayload(data);
  const mapped = mapPesajetStatus(
    payload.status ?? payload.paymentStatus ?? payload.transactionStatus
  );
  const status = mapped.status === "COMPLETED" ? "SUCCESSFUL" : mapped.status;
  const finTxId = typeof payload.providerReference === "string" && payload.providerReference.trim() ? payload.providerReference.trim() : typeof payload.reference === "string" && payload.reference.trim() ? payload.reference.trim() : typeof payload.transactionId === "string" && payload.transactionId.trim() ? payload.transactionId.trim() : typeof payload.id === "string" && payload.id.trim() ? payload.id.trim() : "";
  const reason = extractPesajetReason(payload, data) || "";
  return { status, financialTransactionId: finTxId, reason };
}

// serverSecurity.ts
var SUSPICIOUS_PATH_PATTERNS = [
  /\/\.env(?:\.|$)/i,
  /\/\.git(?:\/|$)/i,
  /\/\.svn(?:\/|$)/i,
  /\/\.htaccess$/i,
  /\/\.aws(?:\/|$)/i,
  /\/\.ssh(?:\/|$)/i,
  /\/wp-admin(?:\/|$)/i,
  /\/wp-login\.php$/i,
  /\/wp-content(?:\/|$)/i,
  /\/phpmyadmin(?:\/|$)/i,
  /\/xmlrpc\.php$/i,
  /\/cgi-bin(?:\/|$)/i,
  /\/etc\/passwd$/i,
  /\/actuator(?:\/|$)/i,
  /\/server-status$/i
];
var FORBIDDEN_JSON_KEYS = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype",
  "$where",
  "$ne",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$regex",
  "$in",
  "$nin",
  "$or",
  "$and"
]);
function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    const firstHop = xff.split(",")[0]?.trim();
    if (firstHop) return firstHop.slice(0, 64);
  }
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return String(ip).slice(0, 64);
}
function detectSuspiciousRequest(req) {
  const rawUrl = req.originalUrl || req.url || "";
  let decodedUrl = rawUrl;
  try {
    decodedUrl = decodeURIComponent(rawUrl);
  } catch {
    decodedUrl = rawUrl;
  }
  const pathOnly = rawUrl.split("?")[0] || "";
  const decodedPathOnly = decodedUrl.split("?")[0] || "";
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(rawUrl) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(decodedUrl) || /%00/i.test(rawUrl)) {
    return "Control character or null-byte injection attempt";
  }
  if (/(?:^|[\\/]|%2f|%5c)\.\.(?:[\\/]|%2f|%5c|$)/i.test(rawUrl) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(decodedUrl) || /%2e%2e/i.test(rawUrl) || pathOnly.startsWith("/api/") && (rawUrl.includes("\\") || decodedPathOnly.includes("\\"))) {
    return "Path traversal probe";
  }
  for (const pattern of SUSPICIOUS_PATH_PATTERNS) {
    if (pattern.test(pathOnly) || pattern.test(decodedPathOnly)) {
      return "Restricted system or CMS probe";
    }
  }
  return null;
}
function findDangerousObjectKey(value, depth = 0) {
  if (depth > 12 || value === null || typeof value !== "object") {
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findDangerousObjectKey(value[i], depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const record = value;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      return key;
    }
    const hit = findDangerousObjectKey(record[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}
function getRateLimitRule(method, pathname) {
  if (!pathname.startsWith("/api/")) {
    return null;
  }
  if (pathname === "/api/media/proxy-stream" || pathname === "/api/media/proxy-download" || pathname.startsWith("/api/media/r2/")) {
    return null;
  }
  if (method === "POST" && (pathname === "/api/payments/initialize" || pathname === "/api/pesapal/submit-order")) {
    return {
      id: "payment-init",
      maxRequests: 8,
      windowMs: 12e4,
      blockOnExceedMs: 10 * 6e4
    };
  }
  if (pathname.startsWith("/api/payments/gateway-setup") || pathname.startsWith("/api/admin/payment-gateways") && method !== "GET" || pathname === "/api/admin/payment-backend/test" && method !== "GET" || pathname === "/api/admin/pesapal/credentials" && method !== "GET") {
    return {
      id: "gateway-setup",
      maxRequests: 20,
      windowMs: 12e4,
      blockOnExceedMs: 15 * 6e4
    };
  }
  if (pathname === "/api/payments/status" || pathname === "/api/pesapal/status") {
    return {
      id: "payment-status",
      maxRequests: 240,
      windowMs: 12e4,
      blockOnExceedMs: 6e4,
      skipBlockOnExceed: true
    };
  }
  if (method === "POST" && (pathname === "/api/admin/upload" || pathname === "/api/music/upload" || pathname === "/api/admin/r2/upload" || pathname === "/api/music/r2/upload" || pathname === "/api/admin/r2/presign" || pathname === "/api/music/r2/presign")) {
    return {
      id: "upload",
      maxRequests: 180,
      windowMs: 12e4,
      blockOnExceedMs: 10 * 6e4
    };
  }
  if (pathname.startsWith("/api/admin/")) {
    return {
      id: "admin-api",
      maxRequests: 90,
      windowMs: 6e4,
      blockOnExceedMs: 10 * 6e4
    };
  }
  if (pathname === "/api/media/poster-proxy" || pathname === "/api/live-tv/resolve" || pathname === "/api/media/duration" || pathname === "/api/media/download-ticket" || pathname === "/api/media/stream-ticket") {
    return {
      id: "proxy-resolve",
      maxRequests: 90,
      windowMs: 6e4,
      blockOnExceedMs: 5 * 6e4
    };
  }
  if (method === "POST" && pathname === "/api/agent-registrations") {
    return {
      id: "agent-write",
      maxRequests: 10,
      windowMs: 3e5,
      blockOnExceedMs: 10 * 6e4
    };
  }
  return {
    id: "api-general",
    maxRequests: 240,
    windowMs: 6e4,
    blockOnExceedMs: 5 * 6e4
  };
}
function isAuthStrikeTarget(pathname) {
  return pathname.startsWith("/api/admin/") || pathname.startsWith("/api/payments/gateway-setup") || pathname === "/api/payments/status" || pathname === "/api/payments/initialize" || pathname === "/api/pesapal/submit-order" || pathname === "/api/pesapal/status" || pathname.startsWith("/api/music/") || pathname.startsWith("/api/agent-registrations") || pathname === "/api/site-promotions" || pathname === "/api/agent-movies";
}
function applySecurityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=(), payment=(self)");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  const protoHeader = req.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  if (req.secure || protoHeader === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (req.path.startsWith("/api/")) {
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  } else {
    res.setHeader("Content-Security-Policy", "base-uri 'self'; object-src 'none'");
  }
  next();
}
function isCrossSiteMediaLeech(req) {
  const secFetchSite = String(req.headers["sec-fetch-site"] || "").trim().toLowerCase();
  const secFetchDest = String(req.headers["sec-fetch-dest"] || "").trim().toLowerCase();
  if (secFetchSite === "cross-site" && (secFetchDest === "video" || secFetchDest === "audio" || secFetchDest === "empty")) {
    return true;
  }
  const originHeader = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
  if (!originHeader || originHeader === "null") {
    return false;
  }
  try {
    const reqOrigin = new URL(originHeader).origin.toLowerCase();
    const hostHeader = req.headers["x-forwarded-host"]?.split(",")[0]?.trim() || req.get("host") || "";
    const proto = req.headers["x-forwarded-proto"]?.split(",")[0]?.trim() || req.protocol || "https";
    if (hostHeader) {
      const sameOrigin = `${proto}://${hostHeader}`.toLowerCase();
      if (reqOrigin === sameOrigin) return false;
      const altOrigin = `${proto === "https" ? "http" : "https"}://${hostHeader}`.toLowerCase();
      if (reqOrigin === altOrigin) return false;
    }
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      if (reqOrigin === new URL(appUrl).origin.toLowerCase()) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
function getAllowedCorsOrigin(req) {
  const originHeader = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
  if (!originHeader || originHeader === "null") return null;
  try {
    const parsedOrigin = new URL(originHeader).origin;
    const hostHeader = req.headers["x-forwarded-host"]?.split(",")[0]?.trim() || req.get("host") || "";
    const proto = req.headers["x-forwarded-proto"]?.split(",")[0]?.trim() || req.protocol || "https";
    if (hostHeader) {
      const expected = `${proto}://${hostHeader}`.toLowerCase();
      const alt = `${proto === "https" ? "http" : "https"}://${hostHeader}`.toLowerCase();
      if (parsedOrigin.toLowerCase() === expected || parsedOrigin.toLowerCase() === alt) {
        return parsedOrigin;
      }
    }
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      if (parsedOrigin.toLowerCase() === new URL(appUrl).origin.toLowerCase()) {
        return parsedOrigin;
      }
    }
  } catch {
    return null;
  }
  return null;
}
function createSecurityShield(options = {}) {
  const blockDurationMs = options.blockDurationMs ?? 15 * 6e4;
  const repeatBlockDurationMs = options.repeatBlockDurationMs ?? 60 * 6e4;
  const authStrikeWindowMs = options.authStrikeWindowMs ?? 5 * 6e4;
  const authStrikeThreshold = options.authStrikeThreshold ?? 8;
  const maxBlockedIps = options.maxBlockedIps ?? 5e3;
  const maxRateBuckets = options.maxRateBuckets ?? 1e4;
  const blockedIps = /* @__PURE__ */ new Map();
  const rateBuckets = /* @__PURE__ */ new Map();
  const authStrikes = /* @__PURE__ */ new Map();
  function pruneMap(map, maxSize, now) {
    if (map.size <= maxSize) return;
    for (const [key, val] of map.entries()) {
      const exp = val.blockedUntil ?? val.resetAt ?? 0;
      if (exp <= now) {
        map.delete(key);
      }
      if (map.size <= maxSize) return;
    }
    while (map.size > maxSize) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === void 0) break;
      map.delete(oldestKey);
    }
  }
  function blockIp(ip, reason, durationMs = blockDurationMs) {
    const now = Date.now();
    const prev = blockedIps.get(ip);
    const strikes = (prev?.strikes ?? 0) + 1;
    const effectiveDuration = strikes > 1 ? Math.max(durationMs, repeatBlockDurationMs) : durationMs;
    const record = {
      blockedUntil: now + effectiveDuration,
      strikes,
      reason
    };
    blockedIps.set(ip, record);
    pruneMap(blockedIps, maxBlockedIps, now);
    return record;
  }
  function recordAuthStrike(ip) {
    const now = Date.now();
    const existing = authStrikes.get(ip);
    if (!existing || existing.resetAt <= now) {
      authStrikes.set(ip, { count: 1, resetAt: now + authStrikeWindowMs });
      pruneMap(authStrikes, maxBlockedIps, now);
      return;
    }
    existing.count += 1;
    if (existing.count >= authStrikeThreshold) {
      authStrikes.delete(ip);
      blockIp(ip, "Repeated unauthorized access attempts");
    }
  }
  function shieldMiddleware(req, res, next) {
    const ip = getClientIp(req);
    const now = Date.now();
    const activeBlock = blockedIps.get(ip);
    if (activeBlock) {
      if (activeBlock.blockedUntil > now) {
        const retryAfterSec = Math.max(1, Math.ceil((activeBlock.blockedUntil - now) / 1e3));
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(403).json({
          error: "Access temporarily blocked due to suspicious or excessive activity."
        });
        return;
      }
      if (now - activeBlock.blockedUntil > repeatBlockDurationMs) {
        blockedIps.delete(ip);
      }
    }
    const suspiciousReason = detectSuspiciousRequest(req);
    if (suspiciousReason) {
      const record = blockIp(ip, suspiciousReason);
      const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(403).json({
        error: "Request blocked by security policy."
      });
      return;
    }
    const rule = getRateLimitRule(req.method.toUpperCase(), req.path);
    if (rule) {
      const bucketKey = `${rule.id}:${ip}`;
      const existing = rateBuckets.get(bucketKey);
      if (!existing || existing.resetAt <= now) {
        rateBuckets.set(bucketKey, { count: 1, resetAt: now + rule.windowMs });
        pruneMap(rateBuckets, maxRateBuckets, now);
      } else {
        existing.count += 1;
        if (existing.count > rule.maxRequests) {
          if (rule.skipBlockOnExceed) {
            const retryAfterSec2 = Math.max(1, Math.ceil((existing.resetAt - now) / 1e3));
            res.setHeader("Retry-After", String(retryAfterSec2));
            res.status(429).json({
              error: "Too many status checks right now. Retrying shortly."
            });
            return;
          }
          const record = blockIp(ip, `Rate limit exceeded (${rule.id})`, rule.blockOnExceedMs);
          const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - now) / 1e3));
          res.setHeader("Retry-After", String(retryAfterSec));
          res.status(429).json({
            error: "Too many requests detected. Access has been temporarily restricted."
          });
          return;
        }
      }
    }
    if (isAuthStrikeTarget(req.path)) {
      res.on("finish", () => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          recordAuthStrike(ip);
        }
      });
    }
    next();
  }
  function bodyInspectionMiddleware(req, res, next) {
    if (req.body && typeof req.body === "object") {
      const dangerousKey = findDangerousObjectKey(req.body);
      if (dangerousKey) {
        const ip = getClientIp(req);
        const record = blockIp(ip, `Dangerous payload key (${dangerousKey})`);
        const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - Date.now()) / 1e3));
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(403).json({ error: "Invalid request payload rejected by security policy." });
        return;
      }
    }
    next();
  }
  return {
    shieldMiddleware,
    bodyInspectionMiddleware,
    blockIp,
    recordAuthStrike,
    isBlocked: (ip) => {
      const entry = blockedIps.get(ip);
      return Boolean(entry && entry.blockedUntil > Date.now());
    }
  };
}
function createReplayGuard(maxEntries = 1e4, ttlMs = 24 * 60 * 6e4) {
  const seen = /* @__PURE__ */ new Map();
  function prune(now) {
    if (seen.size <= maxEntries) return;
    for (const [key, entry] of seen.entries()) {
      if (entry.expiresAt <= now) {
        seen.delete(key);
      }
      if (seen.size <= maxEntries) return;
    }
    while (seen.size > maxEntries) {
      const oldest = seen.keys().next().value;
      if (oldest === void 0) break;
      seen.delete(oldest);
    }
  }
  return {
    /**
     * Records a verified payment receipt for `uid`. Returns false if the same key
     * was already claimed by a different user (replay attack). Same-user idempotent
     * retries within TTL remain allowed.
     */
    claim(receiptKey, uid) {
      const now = Date.now();
      const existing = seen.get(receiptKey);
      if (existing && existing.expiresAt > now) {
        return existing.uid === uid;
      }
      seen.set(receiptKey, { uid, expiresAt: now + ttlMs });
      prune(now);
      return true;
    }
  };
}

// server.ts
var execFileAsync = promisify(execFile);
dotenv.config({ path: ".env.development.local", override: false });
dotenv.config({ override: false });
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var appletFirebaseConfig = {};
var configCandidates = [
  path2.resolve(__dirname, "firebase-applet-config.json"),
  path2.resolve(process.cwd(), "firebase-applet-config.json"),
  path2.resolve(__dirname, "..", "firebase-applet-config.json")
];
for (const configPath of configCandidates) {
  try {
    if (fs2.existsSync(configPath)) {
      appletFirebaseConfig = JSON.parse(fs2.readFileSync(configPath, "utf8"));
      break;
    }
  } catch {
  }
}
var firebaseProjectId = appletFirebaseConfig.projectId || process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || "";
var firebaseApiKey = appletFirebaseConfig.apiKey || process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || "";
var firebaseDatabaseId = appletFirebaseConfig.firestoreDatabaseId || process.env.VITE_FIREBASE_DATABASE_ID || "(default)";
var allowedFirebaseProjectIds = new Set(
  [
    appletFirebaseConfig.projectId,
    process.env.VITE_FIREBASE_PROJECT_ID,
    process.env.FIREBASE_PROJECT_ID
  ].map((v) => (v || "").trim()).filter(Boolean)
);
var DEFAULT_NEON_AUTH_URL = "https://ep-delicate-feather-bnrz1a8a.neonauth.c-10.us-east-2.aws.neon.tech/neondb/auth";
var neonAuthUrl = (process.env.NEON_AUTH_URL || process.env.VITE_NEON_AUTH_URL || DEFAULT_NEON_AUTH_URL).trim().replace(/\/+$/, "");
var neonAuthJwksUrl = (process.env.NEON_AUTH_JWKS_URL || `${neonAuthUrl}/.well-known/jwks.json`).trim();
var cachedNeonAuthOrigin = "";
try {
  cachedNeonAuthOrigin = new URL(neonAuthUrl).origin;
} catch {
  cachedNeonAuthOrigin = "";
}
var cachedNeonJwks = null;
function getNeonJwks() {
  if (!neonAuthJwksUrl) return null;
  if (!cachedNeonJwks) {
    try {
      cachedNeonJwks = createRemoteJWKSet(new URL(neonAuthJwksUrl), {
        timeoutDuration: 6e3
      });
    } catch (err) {
      console.warn(
        "[auth] Invalid Neon JWKS URL:",
        err instanceof Error ? err.message : "unknown"
      );
      return null;
    }
  }
  return cachedNeonJwks;
}
function getOrInitFirebaseAdminApp() {
  if (!firebaseProjectId) {
    throw new Error("Firebase project ID is not configured.");
  }
  return getApps().length ? getApp() : initializeFirebaseAdminApp({ projectId: firebaseProjectId });
}
function getAdminFirestore() {
  const adminApp = getOrInitFirebaseAdminApp();
  return firebaseDatabaseId && firebaseDatabaseId !== "(default)" ? getFirebaseAdminFirestore(adminApp, firebaseDatabaseId) : getFirebaseAdminFirestore(adminApp);
}
async function verifyNeonAuthJwt(token) {
  const jwks = getNeonJwks();
  if (!jwks || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (header.alg !== "EdDSA") return null;
    const { payload } = await jwtVerify(token, jwks, {
      algorithms: ["EdDSA"],
      clockTolerance: 60
    });
    if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) {
      return null;
    }
    if (cachedNeonAuthOrigin && typeof payload.iss === "string" && payload.iss) {
      let issOrigin = "";
      try {
        issOrigin = new URL(payload.iss).origin;
      } catch {
        return null;
      }
      if (issOrigin !== cachedNeonAuthOrigin) {
        console.warn(`[auth] Neon JWT issuer mismatch (${issOrigin}).`);
        return null;
      }
    }
    const email = typeof payload.email === "string" ? payload.email.trim() : "";
    const rawName = typeof payload.name === "string" ? payload.name.trim() : "";
    const emailVerified = Boolean(payload.emailVerified ?? payload.email_verified);
    return {
      uid: payload.sub,
      email,
      displayName: rawName || (email ? email.split("@")[0] : "Member"),
      emailVerified,
      signInProvider: "neon"
    };
  } catch (err) {
    console.warn(
      "[auth] Neon JWT verification failed:",
      err instanceof Error ? err.message : "unknown"
    );
    return null;
  }
}
function extractBearerHeaderOnly(input) {
  if (!input) return null;
  if (typeof input === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(input.trim());
    return match ? match[1].trim() || null : null;
  }
  const authHeader = input.headers.authorization;
  if (typeof authHeader === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) return match[1].trim();
  }
  return null;
}
function extractFirebaseHeaderOnly(input) {
  if (!input || typeof input === "string") return null;
  const customHeader = input.headers["x-firebase-id-token"];
  const rawCustom = Array.isArray(customHeader) ? customHeader[0] : customHeader;
  if (typeof rawCustom === "string" && rawCustom.trim()) {
    return rawCustom.trim().replace(/^Bearer\s+/i, "") || null;
  }
  return null;
}
function ensureWritableDir(primaryDir, fallbackSubdir) {
  try {
    fs2.mkdirSync(primaryDir, { recursive: true });
    return primaryDir;
  } catch {
    const fallback = path2.join(os.tmpdir(), fallbackSubdir);
    try {
      fs2.mkdirSync(fallback, { recursive: true });
    } catch {
    }
    return fallback;
  }
}
var UPLOADS_DIR = ensureWritableDir(
  process.env.VERCEL || process.env.K_SERVICE ? path2.join(os.tmpdir(), "calmaleng-uploads") : path2.resolve(__dirname, "uploads"),
  "calmaleng-uploads"
);
var CHUNK_STAGING_ROOT = ensureWritableDir(
  path2.join(UPLOADS_DIR, ".chunks"),
  "calmaleng-upload-chunks"
);
var R2_CHUNK_STAGING_ROOT = ensureWritableDir(
  path2.join(os.tmpdir(), "calmaleng-r2-chunks"),
  "calmaleng-r2-chunks"
);
var BOOTSTRAPPED_ADMIN_EMAILS = /* @__PURE__ */ new Set([
  "wanluomovies@gmail.com"
]);
var ALLOWED_VIDEO_EXTS = /* @__PURE__ */ new Set([
  ".mp4",
  ".webm",
  ".mov",
  ".m4v",
  ".ogg",
  ".ogv",
  ".mkv",
  ".avi",
  ".wmv",
  ".flv",
  ".f4v",
  ".ts",
  ".m2ts",
  ".mts",
  ".mpg",
  ".mpeg",
  ".3gp",
  ".3g2",
  ".vob",
  ".asf",
  ".divx"
]);
var ALLOWED_AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".wav", ".aac", ".m4a", ".ogg", ".flac"]);
var ALLOWED_IMAGE_EXTS = /* @__PURE__ */ new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".jfif",
  ".gif",
  ".avif",
  ".bmp",
  ".ico",
  ".svg",
  ".tif",
  ".tiff",
  ".heic",
  ".heif",
  ".apng",
  ".jp2"
]);
var UNIVERSAL_WEB_IMAGE_EXTS = /* @__PURE__ */ new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
var MAX_VIDEO_BYTES = 500 * 1024 * 1024;
var MAX_R2_PROXY_VIDEO_BYTES = 250 * 1024 * 1024;
var MAX_AUDIO_BYTES = 100 * 1024 * 1024;
var MAX_IMAGE_BYTES = 15 * 1024 * 1024;
var MAX_SINGLE_CHUNK_BYTES = 20 * 1024 * 1024;
var DEFAULT_PLAN_CATALOG = {
  "watch-4h": {
    title: "Watch Only (4h)",
    amountUgx: 1e3,
    accessType: "timed",
    durationMinutes: 240
  },
  "single-movie": {
    title: "Per Movie",
    amountUgx: 3500,
    accessType: "per-movie",
    durationMinutes: 1440
  },
  agent: {
    title: "Agent Pass",
    amountUgx: 1e4,
    accessType: "timed",
    durationMinutes: 4320
  }
};
function getServerDefaultDurationMinutes(planId) {
  if (planId === "watch-4h") return 240;
  if (planId === "single-movie" || planId === "per-movie") return 1440;
  if (planId === "watch-1-week" || planId === "all-1-week" || planId === "1-week") return 10080;
  if (planId === "1-day") return 1440;
  if (planId === "agent" || planId === "3-days") return 4320;
  if (planId === "1-month") return 43200;
  if (planId === "30-mins") return 30;
  return 240;
}
function inferServerPlanAccessType(planId, rawAccessType) {
  if (rawAccessType === "all-movies" || rawAccessType === "per-movie" || rawAccessType === "timed" || rawAccessType === "music-upload") {
    return rawAccessType;
  }
  if (planId === "single-movie" || planId === "per-movie") return "per-movie";
  if (planId === "music-upload") return "music-upload";
  if (planId === "watch-4h" || planId === "agent" || planId === "watch-1-week" || planId === "all-1-week" || planId === "1-day" || planId === "3-days" || planId === "1-week" || planId === "1-month" || planId === "30-mins") {
    return "timed";
  }
  return "timed";
}
function formatDisplayAmount(amount) {
  return Number.isInteger(amount) ? amount.toLocaleString() : amount.toLocaleString(void 0, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
var PESAPAL_PLAN_CODES = {
  W4: "watch-4h",
  SM: "single-movie",
  AG: "agent",
  W1W: "watch-1-week",
  W7: "all-1-week",
  D1: "1-day",
  D3: "3-days",
  W1: "1-week",
  M1: "1-month",
  T: "30-mins",
  P: "per-movie",
  A: "all-movies",
  U: "music-upload",
  M: "custom-amount",
  C: "custom-plan"
};
function createPesapalMerchantReference(uid, planId, amountUgx, currency = "UGX") {
  const code = Object.entries(PESAPAL_PLAN_CODES).find(([, id]) => id === planId)?.[0] || "C";
  const minorUnits = Math.max(1, Math.round(normalizePaymentAmount(amountUgx) * 100));
  const safeUid = uid.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 12) || "guest";
  const safeCurrency = normalizePaymentCurrency(currency);
  return `C2_${safeUid}_${code}_${minorUnits.toString(36)}_${safeCurrency}_${Date.now().toString(36)}`.slice(0, 50);
}
function recoverPesapalOrder(merchantReference, _uid) {
  if (merchantReference.startsWith("C2_")) {
    const parts2 = merchantReference.slice(3).split("_");
    const planCodeIndex2 = parts2.findIndex((p) => Object.hasOwn(PESAPAL_PLAN_CODES, p));
    if (planCodeIndex2 === -1 || parts2.length < planCodeIndex2 + 3) return null;
    const planCode2 = parts2[planCodeIndex2];
    const minorUnits = Number.parseInt(parts2[planCodeIndex2 + 1], 36);
    const currency = parts2[planCodeIndex2 + 2];
    if (!Number.isSafeInteger(minorUnits) || minorUnits < 1 || !/^[A-Z]{3}$/.test(currency)) {
      return null;
    }
    return {
      planId: PESAPAL_PLAN_CODES[planCode2],
      amountUgx: Math.round(minorUnits) / 100,
      currency
    };
  }
  if (!merchantReference.startsWith("C_")) return null;
  const parts = merchantReference.slice(2).split("_");
  if (parts.length < 4) return null;
  const planCodeIndex = parts.findIndex((p) => Object.hasOwn(PESAPAL_PLAN_CODES, p));
  if (planCodeIndex === -1 || parts.length < planCodeIndex + 2) return null;
  const planCode = parts[planCodeIndex];
  const amountUgx = Number.parseInt(parts[planCodeIndex + 1], 36);
  if (!Number.isSafeInteger(amountUgx) || amountUgx < 1) {
    return null;
  }
  return { planId: PESAPAL_PLAN_CODES[planCode], amountUgx, currency: "UGX" };
}
var pendingOrders = /* @__PURE__ */ new Map();
var cachedIpnId = null;
var cachedIpnUrl = null;
var cachedIpnBaseUrl = null;
function getPesapalBaseUrl() {
  const envMode = (process.env.PESAPAL_ENV || "live").toLowerCase();
  return envMode === "sandbox" ? "https://cybqa.pesapal.com/pesapalv3" : "https://pay.pesapal.com/v3";
}
function isBlockedPrivateHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "::" || host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("::ffff:")) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127) {
      return true;
    }
    return false;
  }
  return !host.includes(".");
}
function isBlockedIpAddress2(rawIp) {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!ip) return true;
  if (ip.startsWith("::ffff:")) {
    return isBlockedIpAddress2(ip.slice("::ffff:".length));
  }
  if (net2.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 0 || a === 192 && b === 168 || a === 198 && (b === 18 || b === 19) || a >= 224;
  }
  if (net2.isIPv6(ip)) {
    return ip === "::" || ip === "::1" || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb") || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("ff");
  }
  return true;
}
async function assertPublicExternalUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2e3) {
    throw new Error("Invalid external URL.");
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isBlockedPrivateHostname(host)) {
    throw new Error("Private or local network URLs are not allowed.");
  }
  if (net2.isIP(host)) {
    if (isBlockedIpAddress2(host)) {
      throw new Error("Private or local network IP addresses are not allowed.");
    }
    return parsed;
  }
  const records = await dns2.lookup(host, { all: true }).catch(() => []);
  if (records.length === 0) {
    throw new Error("Unable to resolve the host for this URL.");
  }
  for (const record of records) {
    if (isBlockedIpAddress2(record.address)) {
      throw new Error("URL resolves to a restricted network address.");
    }
  }
  return parsed;
}
async function readStreamWithLimit(body, maxBytes) {
  if (!body) return { buffer: Buffer.alloc(0), truncated: false };
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(Buffer.from(value.subarray(0, remaining)));
          total += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => void 0);
        break;
      }
      chunks.push(Buffer.from(value));
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return { buffer: Buffer.concat(chunks), truncated };
}
async function fetchExternalSafe(rawUrl, options) {
  let currentUrl = rawUrl.trim();
  const cookieJar = /* @__PURE__ */ new Map();
  for (let hop = 0; hop < 6; hop += 1) {
    const validatedUrl = await assertPublicExternalUrl(currentUrl);
    const cookieHeader = Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
    const upstream = await fetch(validatedUrl.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: options.accept,
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        ...cookieHeader ? { Cookie: cookieHeader } : {}
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8e3)
    });
    const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
    for (const rawCookie of setCookies) {
      const pair = rawCookie.split(";")[0]?.trim();
      const eqIdx = pair ? pair.indexOf("=") : -1;
      if (pair && eqIdx > 0) {
        cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
      }
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      await upstream.body?.cancel().catch(() => void 0);
      if (!location) {
        throw new Error("Upstream redirect missing Location header.");
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }
    const contentType = (upstream.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const isHtml = contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
    const readLimit = options.allowTruncateHtml && !isHtml ? 65536 : options.maxBytes;
    const { buffer, truncated } = await readStreamWithLimit(upstream.body, readLimit);
    if (truncated && !options.allowTruncateHtml) {
      throw new Error("External file exceeds the allowed size limit.");
    }
    return {
      status: upstream.status,
      ok: upstream.ok,
      contentType,
      finalUrl: validatedUrl.toString(),
      buffer
    };
  }
  throw new Error("Too many redirects from external URL.");
}
var SAFE_IMAGE_MIME_TYPES = /* @__PURE__ */ new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/jfif",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/apng"
]);
function detectImageContentType(buffer, headerMime) {
  const normalizedHeader = headerMime.toLowerCase().split(";")[0].trim();
  if (normalizedHeader === "image/svg+xml" || normalizedHeader.includes("html") || normalizedHeader.includes("xml")) {
    return null;
  }
  const headText = buffer.subarray(0, Math.min(256, buffer.length)).toString("utf8").trimStart().toLowerCase();
  if (headText.startsWith("<svg") || headText.startsWith("<?xml") || headText.startsWith("<!doctype html") || headText.startsWith("<html")) {
    return null;
  }
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
    return "image/jpeg";
  }
  if (buffer.length >= 8 && buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 && buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10) {
    return "image/png";
  }
  if (buffer.length >= 6 && buffer.subarray(0, 4).toString("ascii") === "GIF8") {
    return "image/gif";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
    if (brand === "avif" || brand === "avis") {
      return "image/avif";
    }
  }
  if (buffer.length >= 2 && buffer[0] === 66 && buffer[1] === 77) {
    return "image/bmp";
  }
  if (SAFE_IMAGE_MIME_TYPES.has(normalizedHeader)) {
    return normalizedHeader === "image/jfif" || normalizedHeader === "image/jpg" || normalizedHeader === "image/pjpeg" ? "image/jpeg" : normalizedHeader;
  }
  return null;
}
function isGoogleDriveFolderUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== "drive.google.com" && !host.endsWith(".drive.google.com")) return false;
    return /\/folders?\//i.test(parsed.pathname) || parsed.pathname.toLowerCase() === "/folderview";
  } catch {
    return false;
  }
}
function extractGoogleDriveFileId(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed || isGoogleDriveFolderUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    let candidate = null;
    if (host === "drive.google.com" || host.endsWith(".drive.google.com") || host === "docs.google.com" || host === "drive.usercontent.google.com") {
      const fileMatch = /\/file\/(?:[^/]+\/)*d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = fileMatch?.[1] || parsed.searchParams.get("id");
    } else if (/^lh\d+\.googleusercontent\.com$/i.test(host)) {
      const lhMatch = /^\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = lhMatch?.[1] || null;
    }
    if (candidate && /^[a-zA-Z0-9_-]{10,120}$/.test(candidate)) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}
function getGoogleDrivePosterCandidates(fileId) {
  const encoded = encodeURIComponent(fileId);
  return [
    `https://drive.google.com/thumbnail?id=${encoded}&sz=w1600`,
    `https://drive.google.com/thumbnail?id=${encoded}&sz=w1000`,
    `https://lh3.googleusercontent.com/d/${encoded}=w1600`,
    `https://drive.usercontent.google.com/download?id=${encoded}&export=view&confirm=t`,
    `https://drive.google.com/uc?export=view&id=${encoded}&confirm=t`
  ];
}
async function fetchGoogleDriveImage(fileId, timeoutMs = 5500) {
  const candidates = getGoogleDrivePosterCandidates(fileId);
  let sawLoginWall = false;
  for (const candidateUrl of candidates) {
    try {
      const fetched = await fetchExternalSafe(candidateUrl, {
        accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        maxBytes: MAX_IMAGE_BYTES,
        timeoutMs
      });
      if (fetched.finalUrl.includes("accounts.google.com")) {
        sawLoginWall = true;
        break;
      }
      if (!fetched.ok) continue;
      const detectedMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (detectedMime) {
        return {
          buffer: fetched.buffer,
          detectedMime,
          finalUrl: fetched.finalUrl,
          canonicalUrl: candidates[0]
        };
      }
    } catch {
    }
  }
  if (!sawLoginWall) {
    try {
      const viewPage = await fetchExternalSafe(
        `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
        {
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          maxBytes: 512 * 1024,
          timeoutMs,
          allowTruncateHtml: true
        }
      );
      if (viewPage.finalUrl.includes("accounts.google.com")) {
        sawLoginWall = true;
      } else if (viewPage.ok) {
        const html = viewPage.buffer.toString("utf8");
        const extracted = extractPosterFromHtml(html, viewPage.finalUrl);
        if (extracted.posterUrl && !extracted.posterUrl.includes("ssl.gstatic.com/docs/doclist/images/") && !extracted.posterUrl.includes("drive_2020q4")) {
          const imgFetched = await fetchExternalSafe(extracted.posterUrl, {
            accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            maxBytes: MAX_IMAGE_BYTES,
            timeoutMs
          });
          if (imgFetched.ok) {
            const detectedMime = detectImageContentType(imgFetched.buffer, imgFetched.contentType);
            if (detectedMime) {
              return {
                buffer: imgFetched.buffer,
                detectedMime,
                finalUrl: imgFetched.finalUrl,
                canonicalUrl: candidates[0]
              };
            }
          }
        }
      }
    } catch {
    }
  }
  if (sawLoginWall) {
    throw new Error(
      'This Google Drive file is private. In Google Drive, click Share and set General access to "Anyone with the link".'
    );
  }
  throw new Error(
    'Google Drive image could not be loaded. Make sure the file is an image (JPG/PNG/WebP) shared with "Anyone with the link".'
  );
}
function decodeHtmlAttributeEntities(raw) {
  return raw.replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").trim();
}
function parseHtmlTagAttributes(tag) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = decodeHtmlAttributeEntities(val);
  }
  return attrs;
}
function findImageInJsonLd(node) {
  if (!node) return null;
  if (typeof node === "string") return node.trim() || null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findImageInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === "object") {
    const rec = node;
    if ("image" in rec) {
      const found = findImageInJsonLd(rec.image);
      if (found) return found;
    }
    if ("thumbnailUrl" in rec) {
      const found = findImageInJsonLd(rec.thumbnailUrl);
      if (found) return found;
    }
    if ("url" in rec && typeof rec.url === "string") {
      return rec.url.trim() || null;
    }
    if ("@graph" in rec) {
      const found = findImageInJsonLd(rec["@graph"]);
      if (found) return found;
    }
  }
  return null;
}
function extractPosterFromHtml(html, baseUrl) {
  let ogTitle = null;
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch?.[1] ? decodeHtmlAttributeEntities(titleMatch[1].replace(/\s+/g, " ")) : null;
  const metaCandidates = /* @__PURE__ */ new Map();
  const metaTagRegex = /<meta\b[^>]*>/gi;
  let metaMatch;
  while ((metaMatch = metaTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(metaMatch[0]);
    const key = (attrs.property || attrs.name || attrs.itemprop || "").toLowerCase();
    const content = attrs.content;
    if (!key || !content) continue;
    if (key === "og:title" || key === "twitter:title") {
      ogTitle = ogTitle || content;
    }
    if (!metaCandidates.has(key)) {
      metaCandidates.set(key, content);
    }
  }
  let imageSrcLink = null;
  const linkTagRegex = /<link\b[^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(linkMatch[0]);
    const rel = (attrs.rel || "").toLowerCase().split(/\s+/);
    if (rel.includes("image_src") && attrs.href) {
      imageSrcLink = attrs.href;
      break;
    }
  }
  let jsonLdImage = null;
  const ldJsonRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch;
  while ((ldMatch = ldJsonRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(ldMatch[1]);
      const found = findImageInJsonLd(parsed);
      if (found) {
        jsonLdImage = found;
        break;
      }
    } catch {
    }
  }
  let firstImgSrc = null;
  const imgTagRegex = /<img\b[^>]*>/gi;
  let imgMatch;
  while ((imgMatch = imgTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(imgMatch[0]);
    const candidate = attrs.src || attrs["data-src"] || "";
    if (!candidate || candidate.startsWith("data:")) continue;
    const lower = candidate.toLowerCase().split("?")[0];
    if (lower.endsWith(".svg") || lower.includes("sprite") || lower.includes("favicon") || lower.includes("logo")) {
      continue;
    }
    firstImgSrc = candidate;
    break;
  }
  const orderedCandidates = [
    metaCandidates.get("og:image:secure_url"),
    metaCandidates.get("og:image"),
    metaCandidates.get("og:image:url"),
    metaCandidates.get("twitter:image:src"),
    metaCandidates.get("twitter:image"),
    metaCandidates.get("image"),
    imageSrcLink,
    jsonLdImage,
    firstImgSrc
  ];
  for (const rawCandidate of orderedCandidates) {
    if (!rawCandidate) continue;
    try {
      const resolved = new URL(rawCandidate, baseUrl);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") {
        return {
          posterUrl: resolved.toString(),
          pageTitle: (ogTitle || rawTitle || "").slice(0, 120) || null
        };
      }
    } catch {
    }
  }
  return {
    posterUrl: null,
    pageTitle: (ogTitle || rawTitle || "").slice(0, 120) || null
  };
}
function validatePaymentBackendUrl(rawUrl) {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedPrivateHostname(parsed.hostname)) return null;
    return trimmed.replace(/\/+$/, "");
  } catch {
    return null;
  }
}
function isPesapalHost(urlStr) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host === "pay.pesapal.com" || host === "cybqa.pesapal.com" || host.endsWith(".pesapal.com");
  } catch {
    return false;
  }
}
async function getLivePaymentBackendUrl() {
  const fallback = getPesapalBaseUrl();
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/payment`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return fallback;
    const docData = await res.json();
    const configured = validatePaymentBackendUrl(docData.fields?.paymentBackendUrl?.stringValue);
    return configured || fallback;
  } catch {
    return fallback;
  }
}
async function getPesapalCredentialState() {
  const envKey = (process.env.PESAPAL_CONSUMER_KEY || process.env.API_KEY_4 || "").trim();
  const envSecret = (process.env.PESAPAL_CONSUMER_SECRET || process.env.API_KEY_2_3 || "").trim();
  const envCredentials = envKey && envSecret ? { consumerKey: envKey, consumerSecret: envSecret } : null;
  try {
    const store = await readGatewayStore();
    const adminCredentials = store.credentials.pesapal;
    if (adminCredentials?.consumerKey && adminCredentials.consumerSecret) {
      return {
        credentials: { consumerKey: adminCredentials.consumerKey, consumerSecret: adminCredentials.consumerSecret },
        source: "admin"
      };
    }
  } catch {
  }
  return { credentials: envCredentials, source: envCredentials ? "environment" : "none" };
}
async function savePesapalCredentials(credentials, updatedBy) {
  const store = await readGatewayStore();
  store.credentials.pesapal = { ...credentials, mode: "live" };
  store.validatedAt.pesapal = (/* @__PURE__ */ new Date()).toISOString();
  if (!store.activeGateway) {
    store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
  }
  await writeGatewayStore(store, updatedBy);
}
function getPesajetEnvCredentials() {
  const publicKey = (process.env.PESAJET_PUBLIC_KEY || "").trim();
  const secretKey = (process.env.PESAJET_SECRET_KEY || "").trim();
  const apiKey = (process.env.PESAJET_API_KEY || "").trim();
  if (!publicKey && !secretKey && !apiKey) return null;
  const mode = (process.env.PESAJET_ENV || "live").trim().toLowerCase() === "sandbox" ? "sandbox" : "live";
  const webhookSecret = (process.env.PESAJET_WEBHOOK_SECRET || "").trim();
  const apiBaseUrl = (process.env.PESAJET_BASE_URL || "").trim();
  return {
    ...publicKey ? { publicKey } : apiKey ? { publicKey: apiKey } : {},
    ...secretKey ? { secretKey } : apiKey ? { secretKey: apiKey } : {},
    ...apiKey ? { apiKey } : {},
    mode,
    ...webhookSecret ? { webhookSecret } : {},
    ...apiBaseUrl ? { apiBaseUrl } : {}
  };
}
var pesajetWebhookEvents = /* @__PURE__ */ new Map();
var MAX_PESAJET_WEBHOOK_EVENTS = 2e3;
var pesajetWebhookDiagLog = [];
var MAX_PESAJET_WEBHOOK_DIAG = 25;
function maskReferenceForDiag(ref) {
  const clean = ref.trim();
  if (!clean) return "\u2014";
  if (clean.length <= 8) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 4)}\u2026${clean.slice(-4)}`;
}
function recordPesajetWebhookDiag(entry) {
  pesajetWebhookDiagLog.unshift(entry);
  if (pesajetWebhookDiagLog.length > MAX_PESAJET_WEBHOOK_DIAG) {
    pesajetWebhookDiagLog.length = MAX_PESAJET_WEBHOOK_DIAG;
  }
}
function recordPesajetWebhookEvent(key, entry) {
  const cleanKey = key.trim();
  if (!cleanKey) return;
  if (pesajetWebhookEvents.size >= MAX_PESAJET_WEBHOOK_EVENTS) {
    const oldestKey = pesajetWebhookEvents.keys().next().value;
    if (oldestKey) pesajetWebhookEvents.delete(oldestKey);
  }
  pesajetWebhookEvents.set(cleanKey, entry);
}
var R2_CREDENTIALS_FILE = path2.resolve(UPLOADS_DIR, "r2-credentials.json");
function normalizeR2Jurisdiction(raw) {
  const val = (raw || "").trim().toLowerCase();
  if (val === "eu") return "eu";
  if (val === "fedramp") return "fedramp";
  return "default";
}
function parseR2AccountIdInput(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { accountId: "" };
  const hostMatch = /^(?:https?:\/\/)?([a-zA-Z0-9_-]{8,64})(?:\.(eu|fedramp))?\.r2\.cloudflarestorage\.com(?:\/.*)?$/i.exec(
    trimmed
  );
  if (hostMatch) {
    const jur = hostMatch[2]?.toLowerCase();
    return {
      accountId: hostMatch[1],
      inferredJurisdiction: jur === "eu" ? "eu" : jur === "fedramp" ? "fedramp" : void 0
    };
  }
  return { accountId: trimmed };
}
function buildR2Host(accountId, jurisdiction) {
  if (jurisdiction === "eu") return `${accountId}.eu.r2.cloudflarestorage.com`;
  if (jurisdiction === "fedramp") return `${accountId}.fedramp.r2.cloudflarestorage.com`;
  return `${accountId}.r2.cloudflarestorage.com`;
}
function loadAdminR2Credentials() {
  try {
    if (fs2.existsSync(R2_CREDENTIALS_FILE)) {
      const data = JSON.parse(fs2.readFileSync(R2_CREDENTIALS_FILE, "utf8"));
      if (data?.accountId && data?.accessKeyId && data?.secretAccessKey && data?.bucket) {
        return data;
      }
    }
  } catch {
  }
  return null;
}
function getR2Config() {
  const adminCreds = loadAdminR2Credentials();
  const parsedAccount = parseR2AccountIdInput(
    adminCreds?.accountId || process.env.R2_ACCOUNT_ID?.trim() || ""
  );
  const accountId = parsedAccount.accountId;
  const accessKeyId = adminCreds?.accessKeyId || process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = adminCreds?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const bucket = adminCreds?.bucket || process.env.R2_BUCKET_NAME?.trim() || "";
  const jurisdiction = normalizeR2Jurisdiction(
    adminCreds?.jurisdiction || process.env.R2_JURISDICTION || parsedAccount.inferredJurisdiction
  );
  const rawPublicUrl = adminCreds?.publicUrl || process.env.R2_PUBLIC_URL?.trim() || "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
    return null;
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    return null;
  }
  const publicUrl = rawPublicUrl ? validatePaymentBackendUrl(rawPublicUrl) : null;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    jurisdiction,
    host: buildR2Host(accountId, jurisdiction),
    publicUrl
  };
}
function validateR2ObjectKey(rawKey) {
  const cleaned = rawKey.trim().replace(/^\/+/, "");
  if (!cleaned || cleaned.length > 400) return null;
  if (cleaned.includes("..") || cleaned.includes("\\") || /[\x00-\x1f]/.test(cleaned)) {
    return null;
  }
  const segments = cleaned.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((seg) => !/^[a-zA-Z0-9._ ()-]+$/.test(seg))) {
    return null;
  }
  const ext = path2.extname(segments[segments.length - 1]).toLowerCase();
  if (!ALLOWED_VIDEO_EXTS.has(ext) && !ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_IMAGE_EXTS.has(ext)) {
    return null;
  }
  return segments.join("/");
}
function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}
function encodeR2Path(rawPath) {
  return rawPath.split("/").map((seg) => encodeRfc3986(seg)).join("/");
}
function sha256Hex(data) {
  return crypto2.createHash("sha256").update(data).digest("hex");
}
function hmacSha256(key, data) {
  return crypto2.createHmac("sha256", key).update(data).digest();
}
function getSigV4Dates(now = /* @__PURE__ */ new Date()) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8)
  };
}
function deriveR2SigningKey(secretAccessKey, dateStamp) {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, "auto");
  const kService = hmacSha256(kRegion, "s3");
  return hmacSha256(kService, "aws4_request");
}
function buildR2SignedHeaders(params) {
  const {
    config,
    method,
    objectKey = "",
    query = {},
    payloadHash = "UNSIGNED-PAYLOAD",
    extraHeaders = {}
  } = params;
  const { amzDate, dateStamp } = getSigV4Dates();
  const rawUriPath = objectKey ? `${config.bucket}/${objectKey}` : config.bucket;
  const canonicalUri = `/${encodeR2Path(rawUriPath)}`;
  const queryPairs = Object.entries(query).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`);
  const canonicalQuery = queryPairs.join("&");
  const baseHeaders = {
    host: config.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v) {
      baseHeaders[k.toLowerCase()] = v.trim();
    }
  }
  const sortedHeaderKeys = Object.keys(baseHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${baseHeaders[k]}
`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join("\n");
  const signingKey = deriveR2SigningKey(config.secretAccessKey, dateStamp);
  const signature = crypto2.createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  const headers = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v) headers[k] = v;
  }
  const url = `https://${config.host}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return { url, headers };
}
function createR2PresignedPutUrl(config, objectKey, expiresSeconds = 900) {
  const { amzDate, dateStamp } = getSigV4Dates();
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalUri = `/${encodeR2Path(`${config.bucket}/${objectKey}`)}`;
  const queryParams = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host"
  };
  const canonicalQuery = Object.entries(queryParams).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join("&");
  const canonicalHeaders = `host:${config.host}
`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "host",
    "UNSIGNED-PAYLOAD"
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join("\n");
  const signingKey = deriveR2SigningKey(config.secretAccessKey, dateStamp);
  const signature = crypto2.createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  return `https://${config.host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
function resolveR2AssetUrl(config, objectKey) {
  if (config.publicUrl) {
    return `${config.publicUrl}/${encodeR2Path(objectKey)}`;
  }
  return `/api/media/r2/${encodeR2Path(objectKey)}`;
}
function decodeXmlEntities(raw) {
  return raw.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
function inferContentTypeFromExt(ext, kind) {
  if (kind === "audio" && ext === ".ogg") return "audio/ogg";
  const map = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
    ".ogg": "video/ogg",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".aac": "audio/aac",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".jfif": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".ico": "image/x-icon",
    ".svg": "image/svg+xml",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".apng": "image/apng",
    ".jp2": "image/jp2"
  };
  return map[ext] || "application/octet-stream";
}
function normalizeMediaContentType(rawHeader, ext, kind) {
  const raw = String(rawHeader || "").toLowerCase().split(";")[0].trim();
  if (!raw || raw === "application/octet-stream" || raw === "binary/octet-stream" || raw === "image/jfif") {
    return inferContentTypeFromExt(ext, kind);
  }
  return raw;
}
function resolveUploadExtension(rawFilename, contentTypeHeader, mediaKind) {
  const ext = path2.extname(rawFilename).toLowerCase();
  if (ext) return ext;
  const mime = String(contentTypeHeader || "").toLowerCase().split(";")[0].trim();
  if (mediaKind === "image") {
    const map = {
      "image/jpeg": ".jpg",
      "image/jpg": ".jpg",
      "image/pjpeg": ".jpg",
      "image/jfif": ".jfif",
      "image/png": ".png",
      "image/webp": ".webp",
      "image/gif": ".gif",
      "image/avif": ".avif",
      "image/bmp": ".bmp",
      "image/x-ms-bmp": ".bmp",
      "image/x-icon": ".ico",
      "image/vnd.microsoft.icon": ".ico",
      "image/svg+xml": ".svg",
      "image/tiff": ".tiff",
      "image/heic": ".heic",
      "image/heif": ".heif",
      "image/apng": ".apng",
      "image/jp2": ".jp2"
    };
    return map[mime] || "";
  }
  if (mediaKind === "audio") {
    const map = {
      "audio/mpeg": ".mp3",
      "audio/mp3": ".mp3",
      "audio/wav": ".wav",
      "audio/x-wav": ".wav",
      "audio/aac": ".aac",
      "audio/mp4": ".m4a",
      "audio/x-m4a": ".m4a",
      "audio/ogg": ".ogg",
      "audio/flac": ".flac"
    };
    return map[mime] || "";
  }
  const videoMap = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "video/x-m4v": ".m4v",
    "video/ogg": ".ogg",
    "video/mpeg": ".mpg",
    "video/mpg": ".mpg",
    "video/x-mpeg": ".mpg",
    "video/mp2t": ".ts"
  };
  return videoMap[mime] || "";
}
function detectFileImageSignature(head) {
  if (head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255) {
    return "jpeg";
  }
  if (head.length >= 8 && head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71 && head[4] === 13 && head[5] === 10 && head[6] === 26 && head[7] === 10) {
    return "png";
  }
  if (head.length >= 6 && head.subarray(0, 4).toString("ascii") === "GIF8") {
    return "gif";
  }
  if (head.length >= 12 && head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") {
    return "webp";
  }
  return null;
}
function shouldKeepOriginalImageFile(head, ext) {
  const sig = detectFileImageSignature(head);
  if (!sig || !UNIVERSAL_WEB_IMAGE_EXTS.has(ext)) return false;
  if (sig === "jpeg") return ext === ".jpg" || ext === ".jpeg";
  if (sig === "png") return ext === ".png";
  if (sig === "gif") return ext === ".gif";
  if (sig === "webp") return ext === ".webp";
  return false;
}
function pickConvertedImageExt(sourceExt) {
  if (sourceExt === ".png" || sourceExt === ".webp" || sourceExt === ".svg" || sourceExt === ".ico" || sourceExt === ".apng" || sourceExt === ".tif" || sourceExt === ".tiff") {
    return ".png";
  }
  return ".jpg";
}
async function convertImageFileToWebFormat(inputPath, sourceExt) {
  const targetExt = pickConvertedImageExt(sourceExt);
  const outputPath = `${inputPath}.converted${targetExt}`;
  const convertArgs = targetExt === ".png" ? [`${inputPath}[0]`, "-auto-orient", "-thumbnail", "2048x2048>", "-strip", outputPath] : [
    `${inputPath}[0]`,
    "-background",
    "white",
    "-alpha",
    "remove",
    "-alpha",
    "off",
    "-auto-orient",
    "-thumbnail",
    "2048x2048>",
    "-strip",
    "-quality",
    "90",
    outputPath
  ];
  try {
    await execFileAsync("convert", convertArgs, { timeout: 25e3 });
    const st = await fs2.promises.stat(outputPath).catch(() => null);
    if (st && st.size > 0) {
      return { outputPath, targetExt };
    }
  } catch {
    await fs2.promises.unlink(outputPath).catch(() => void 0);
  }
  try {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", inputPath, "-frames:v", "1", outputPath],
      { timeout: 25e3 }
    );
    const st = await fs2.promises.stat(outputPath).catch(() => null);
    if (st && st.size > 0) {
      return { outputPath, targetExt };
    }
  } catch {
    await fs2.promises.unlink(outputPath).catch(() => void 0);
  }
  throw new Error("Uploaded image format could not be processed. Please try another image file.");
}
async function normalizeUploadedImageFileOnServer(filePath, ext) {
  const handle = await fs2.promises.open(filePath, "r");
  const head = Buffer.alloc(16);
  try {
    await handle.read(head, 0, 16, 0);
  } finally {
    await handle.close();
  }
  if (shouldKeepOriginalImageFile(head, ext)) {
    const st2 = await fs2.promises.stat(filePath);
    return { path: filePath, ext, size: st2.size };
  }
  const sig = detectFileImageSignature(head);
  if (sig) {
    const extBySig = {
      jpeg: ".jpg",
      png: ".png",
      gif: ".gif",
      webp: ".webp"
    };
    const st2 = await fs2.promises.stat(filePath);
    return { path: filePath, ext: extBySig[sig], size: st2.size };
  }
  const converted = await convertImageFileToWebFormat(filePath, ext);
  await fs2.promises.unlink(filePath).catch(() => void 0);
  const st = await fs2.promises.stat(converted.outputPath);
  return { path: converted.outputPath, ext: converted.targetExt, size: st.size };
}
async function normalizeImageBufferForUpload(bodyBuffer, ext, contentType) {
  const head = bodyBuffer.subarray(0, Math.min(16, bodyBuffer.length));
  if (shouldKeepOriginalImageFile(head, ext)) {
    return { buffer: bodyBuffer, ext, contentType };
  }
  const sig = detectFileImageSignature(head);
  if (sig) {
    const extBySig = {
      jpeg: ".jpg",
      png: ".png",
      gif: ".gif",
      webp: ".webp"
    };
    const nextExt = extBySig[sig];
    return {
      buffer: bodyBuffer,
      ext: nextExt,
      contentType: inferContentTypeFromExt(nextExt, "image")
    };
  }
  const tmpDir = os.tmpdir();
  const safeExt = /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : ".img";
  const tmpInput = path2.join(
    tmpDir,
    `img-norm-${Date.now()}-${crypto2.randomBytes(6).toString("hex")}${safeExt}`
  );
  let tmpOutput = null;
  try {
    await fs2.promises.writeFile(tmpInput, bodyBuffer);
    const converted = await convertImageFileToWebFormat(tmpInput, safeExt);
    tmpOutput = converted.outputPath;
    const outBuffer = await fs2.promises.readFile(converted.outputPath);
    return {
      buffer: outBuffer,
      ext: converted.targetExt,
      contentType: inferContentTypeFromExt(converted.targetExt, "image")
    };
  } finally {
    await fs2.promises.unlink(tmpInput).catch(() => void 0);
    if (tmpOutput) {
      await fs2.promises.unlink(tmpOutput).catch(() => void 0);
    }
  }
}
function sanitizeDownloadFilename(rawRequested, fallbackName, ext) {
  const cleaned = rawRequested.replace(/[/\\:*?"<>|\r\n\x00-\x1f]+/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!cleaned) return fallbackName;
  return cleaned.toLowerCase().endsWith(ext.toLowerCase()) ? cleaned : `${cleaned}${ext}`;
}
var cachedGoogleCerts = null;
async function getGoogleSecureTokenCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && now < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
    { signal: AbortSignal.timeout(5e3) }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public certs (${res.status})`);
  }
  const certs = await res.json();
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1e3 : 3600 * 1e3;
  cachedGoogleCerts = {
    certs,
    expiresAt: now + Math.max(6e4, Math.min(maxAgeMs, 24 * 3600 * 1e3))
  };
  return certs;
}
async function verifyFirebaseJwtWithCerts(idToken) {
  if (allowedFirebaseProjectIds.size === 0) {
    console.warn("[auth] JWT verification skipped: no Firebase project ID configured.");
    return null;
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    console.warn("[auth] JWT verification failed: malformed token.");
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (header.alg !== "RS256" || !header.kid) {
      console.warn("[auth] JWT verification failed: unsupported alg or missing kid.");
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1e3);
    if (!payload.aud || !allowedFirebaseProjectIds.has(payload.aud)) {
      console.warn(`[auth] JWT verification failed: aud mismatch (${String(payload.aud)}).`);
      return null;
    }
    if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) {
      console.warn(`[auth] JWT verification failed: iss mismatch (${String(payload.iss)}).`);
      return null;
    }
    if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
      console.warn("[auth] JWT verification failed: invalid sub.");
      return null;
    }
    if (typeof payload.exp !== "number" || payload.exp <= nowSec - 60) {
      console.warn("[auth] JWT verification failed: token expired.");
      return null;
    }
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 600) {
      console.warn("[auth] JWT verification failed: token iat in future.");
      return null;
    }
    let certs = await getGoogleSecureTokenCerts(false);
    let cert = certs[header.kid];
    if (!cert) {
      certs = await getGoogleSecureTokenCerts(true);
      cert = certs[header.kid];
    }
    if (!cert) {
      console.warn(`[auth] JWT verification failed: unknown cert kid (${header.kid}).`);
      return null;
    }
    const verifier = crypto2.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const validSig = verifier.verify(cert, Buffer.from(sigB64, "base64url"));
    if (!validSig) {
      console.warn("[auth] JWT verification failed: invalid signature.");
      return null;
    }
    const email = typeof payload.email === "string" ? payload.email : "";
    const signInProvider = typeof payload.firebase?.sign_in_provider === "string" ? payload.firebase.sign_in_provider : "";
    return {
      uid: payload.sub,
      email,
      displayName: payload.name || (email ? email.split("@")[0] : "Member"),
      emailVerified: Boolean(payload.email_verified),
      signInProvider
    };
  } catch (err) {
    console.warn("[auth] JWT verification error:", err instanceof Error ? err.message : "unknown");
    return null;
  }
}
function extractSignInProviderFromJwt(idToken) {
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return "";
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload.firebase?.sign_in_provider === "string" ? payload.firebase.sign_in_provider : "";
  } catch {
    return "";
  }
}
function extractIdTokenFromInput(input) {
  if (!input) return null;
  if (typeof input === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(input.trim());
    return match ? match[1].trim() || null : null;
  }
  const customHeader = input.headers["x-firebase-id-token"];
  const rawCustom = Array.isArray(customHeader) ? customHeader[0] : customHeader;
  if (typeof rawCustom === "string" && rawCustom.trim()) {
    const cleaned = rawCustom.trim().replace(/^Bearer\s+/i, "");
    if (cleaned) return cleaned;
  }
  const authHeader = input.headers.authorization;
  if (typeof authHeader === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) return match[1].trim();
  }
  return null;
}
async function verifyFirebaseIdTokenOnly(idToken) {
  if (!idToken) return null;
  if (firebaseApiKey) {
    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(5e3)
        }
      );
      if (res.ok) {
        const data = await res.json();
        const user = data.users?.[0];
        if (user?.localId) {
          const email = typeof user.email === "string" ? user.email : "";
          const jwtProvider = extractSignInProviderFromJwt(idToken);
          const signInProvider = jwtProvider || (Array.isArray(user.providerUserInfo) && user.providerUserInfo.length === 0 && !email ? "anonymous" : "");
          return {
            idToken,
            user: {
              uid: user.localId,
              email,
              displayName: user.displayName || (email ? email.split("@")[0] : "Member"),
              emailVerified: Boolean(user.emailVerified),
              signInProvider
            }
          };
        }
      }
    } catch {
    }
  }
  const jwtUser = await verifyFirebaseJwtWithCerts(idToken);
  if (!jwtUser) return null;
  return { idToken, user: jwtUser };
}
async function verifyFirebaseToken(authSource) {
  const bearerToken = extractBearerHeaderOnly(authSource);
  if (bearerToken) {
    const neonUser = await verifyNeonAuthJwt(bearerToken);
    if (neonUser) {
      let bridgedFirebaseToken = "";
      const rawFirebaseToken = extractFirebaseHeaderOnly(authSource);
      if (rawFirebaseToken) {
        const verifiedBridge = await verifyFirebaseIdTokenOnly(rawFirebaseToken);
        if (verifiedBridge && (verifiedBridge.user.uid === neonUser.uid || neonUser.email && verifiedBridge.user.email.toLowerCase() === neonUser.email.toLowerCase())) {
          bridgedFirebaseToken = verifiedBridge.idToken;
        }
      }
      return { user: neonUser, idToken: bridgedFirebaseToken };
    }
  }
  const idToken = extractIdTokenFromInput(authSource);
  if (!idToken) return null;
  return verifyFirebaseIdTokenOnly(idToken);
}
function isServerRootOwner(user) {
  return user.signInProvider !== "anonymous" && Boolean(user.emailVerified) && BOOTSTRAPPED_ADMIN_EMAILS.has(user.email.trim().toLowerCase());
}
async function isServerAdmin(user, idToken) {
  if (user.signInProvider === "anonymous") return false;
  if (isServerRootOwner(user)) {
    return true;
  }
  if (!idToken) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/admins/${encodeURIComponent(user.uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4e3)
    });
    return res.ok;
  } catch {
    return false;
  }
}
async function hasActiveMusicUploadPass(uid, idToken) {
  if (!firebaseProjectId || !uid || !idToken) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4e3)
    });
    if (!res.ok) return false;
    const docData = await res.json();
    const raw = docData.fields?.musicUploadExpiresAtMs?.integerValue ?? docData.fields?.musicUploadExpiresAtMs?.doubleValue;
    const expiresAtMs = Number(raw);
    return Number.isFinite(expiresAtMs) && expiresAtMs > Date.now();
  } catch {
    return false;
  }
}
function isAgentPlanIdentity(planId, planLabel) {
  const id = (planId || "").trim().toLowerCase();
  const label = (planLabel || "").trim().toLowerCase();
  if (id === "agent" || /^agent([_-].*)?$/.test(id)) return true;
  if (label.includes("agent")) return true;
  return false;
}
var VERIFIED_AGENT_SUB_DIR = process.env.VERCEL ? path2.join("/tmp", "calmaleng-data") : path2.resolve(process.cwd(), ".data");
var VERIFIED_AGENT_SUB_FILE = path2.join(
  VERIFIED_AGENT_SUB_DIR,
  "verified-agent-subscriptions.json"
);
var verifiedAgentSubscriptionsByUid = /* @__PURE__ */ new Map();
var verifiedAgentSubLoaded = false;
var verifiedAgentSubWriteChain = Promise.resolve();
async function ensureVerifiedAgentSubscriptionsLoaded() {
  if (verifiedAgentSubLoaded) return;
  verifiedAgentSubLoaded = true;
  try {
    const raw = await fs2.promises.readFile(VERIFIED_AGENT_SUB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const entry = item;
      if (typeof entry.uid === "string" && entry.uid.trim() && typeof entry.planId === "string" && typeof entry.expiresAtMs === "number" && Number.isFinite(entry.expiresAtMs) && typeof entry.verifiedAtMs === "number" && Number.isFinite(entry.verifiedAtMs)) {
        verifiedAgentSubscriptionsByUid.set(entry.uid, {
          uid: entry.uid,
          planId: entry.planId,
          planLabel: typeof entry.planLabel === "string" ? entry.planLabel : "",
          expiresAtMs: entry.expiresAtMs,
          verifiedAtMs: entry.verifiedAtMs
        });
      }
    }
  } catch {
  }
}
function computeAgentPlanExpiryMs(planId, accessType, durationMinutes) {
  const safePlanId = (planId || "agent").trim();
  const resolvedAccessType = inferServerPlanAccessType(safePlanId, accessType);
  if (resolvedAccessType === "all-movies") {
    if (typeof durationMinutes === "number" && Number.isFinite(durationMinutes) && durationMinutes > 0) {
      return Date.now() + Math.max(1, Math.round(durationMinutes)) * 60 * 1e3;
    }
    return 0;
  }
  const mins = typeof durationMinutes === "number" && Number.isFinite(durationMinutes) && durationMinutes > 0 ? Math.round(durationMinutes) : getServerDefaultDurationMinutes(safePlanId);
  return Date.now() + Math.max(1, mins) * 60 * 1e3;
}
async function recordVerifiedAgentSubscription(uid, planId, planLabel, accessType, durationMinutes) {
  if (!uid || !isAgentPlanIdentity(planId, planLabel)) return;
  await ensureVerifiedAgentSubscriptionsLoaded();
  const now = Date.now();
  const expiresAtMs = computeAgentPlanExpiryMs(planId, accessType, durationMinutes);
  const entry = {
    uid,
    planId: (planId || "agent").trim().slice(0, 64),
    planLabel: (planLabel || "Agent Pass").trim().slice(0, 80),
    expiresAtMs,
    verifiedAtMs: now
  };
  verifiedAgentSubscriptionsByUid.set(uid, entry);
  const snapshot = Array.from(verifiedAgentSubscriptionsByUid.values());
  verifiedAgentSubWriteChain = verifiedAgentSubWriteChain.then(async () => {
    await fs2.promises.mkdir(VERIFIED_AGENT_SUB_DIR, { recursive: true });
    const tempPath = `${VERIFIED_AGENT_SUB_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(snapshot, null, 2), "utf8");
    await fs2.promises.rename(tempPath, VERIFIED_AGENT_SUB_FILE);
  }).catch(() => void 0);
  await verifiedAgentSubWriteChain;
}
async function hasActiveAgentSubscriptionOnServer(uid, idToken) {
  if (!uid) return false;
  await ensureVerifiedAgentSubscriptionsLoaded();
  const now = Date.now();
  let firestoreExplicitlyInactiveAfterVerify = false;
  const cached = verifiedAgentSubscriptionsByUid.get(uid);
  if (firebaseProjectId && idToken) {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(
        firebaseDatabaseId
      )}/documents/users/${encodeURIComponent(uid)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(4e3)
      });
      if (res.ok) {
        const docData = await res.json();
        const isSubscribed = Boolean(docData.fields?.isSubscribed?.booleanValue);
        const activePlanId = docData.fields?.activePlanId?.stringValue || "";
        const activePlanLabel = docData.fields?.activePlanLabel?.stringValue || "";
        const rawExp = docData.fields?.passExpiresAtMs?.integerValue ?? docData.fields?.passExpiresAtMs?.doubleValue;
        const expiresAtMs = rawExp !== void 0 ? Number(rawExp) : 0;
        const isUnexpired = !Number.isFinite(expiresAtMs) || expiresAtMs === 0 || expiresAtMs > now;
        if (isSubscribed && isAgentPlanIdentity(activePlanId, activePlanLabel) && isUnexpired) {
          return true;
        }
        const fsUpdatedIso = docData.fields?.updatedAt?.timestampValue ?? docData.updateTime;
        const fsUpdatedMs = fsUpdatedIso ? Date.parse(fsUpdatedIso) : NaN;
        if (cached && (!isSubscribed || activePlanId === "none") && Number.isFinite(fsUpdatedMs) && fsUpdatedMs > cached.verifiedAtMs + 5e3) {
          firestoreExplicitlyInactiveAfterVerify = true;
        }
      }
    } catch {
    }
  }
  if (cached && !firestoreExplicitlyInactiveAfterVerify) {
    return cached.expiresAtMs === 0 || cached.expiresAtMs > now;
  }
  return false;
}
async function getLiveUgandaPlanCatalog() {
  const buildDefaultCatalog = () => ({
    "watch-4h": {
      id: "watch-4h",
      title: DEFAULT_PLAN_CATALOG["watch-4h"].title,
      label: `${DEFAULT_PLAN_CATALOG["watch-4h"].title} \xB7 ${DEFAULT_PLAN_CATALOG["watch-4h"].amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG["watch-4h"].amountUgx,
      accessType: "timed",
      durationMinutes: DEFAULT_PLAN_CATALOG["watch-4h"].durationMinutes
    },
    "single-movie": {
      id: "single-movie",
      title: DEFAULT_PLAN_CATALOG["single-movie"].title,
      label: `${DEFAULT_PLAN_CATALOG["single-movie"].title} \xB7 ${DEFAULT_PLAN_CATALOG["single-movie"].amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG["single-movie"].amountUgx,
      accessType: "per-movie",
      durationMinutes: DEFAULT_PLAN_CATALOG["single-movie"].durationMinutes
    },
    agent: {
      id: "agent",
      title: DEFAULT_PLAN_CATALOG.agent.title,
      label: `${DEFAULT_PLAN_CATALOG.agent.title} \xB7 ${DEFAULT_PLAN_CATALOG.agent.amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG.agent.amountUgx,
      accessType: "timed",
      durationMinutes: DEFAULT_PLAN_CATALOG.agent.durationMinutes
    }
  });
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/pricing`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return buildDefaultCatalog();
    const docData = await res.json();
    const updatedAtIso = docData.fields?.updatedAt?.timestampValue ?? docData.updateTime;
    const updatedAtMs = updatedAtIso ? Date.parse(updatedAtIso) : NaN;
    const shouldInjectDefaultAgent = !Number.isFinite(updatedAtMs) || updatedAtMs < Date.UTC(2026, 11, 11, 22, 15, 0);
    if (docData.fields?.plans?.arrayValue !== void 0) {
      const dynamicCatalog = {};
      const values = docData.fields.plans.arrayValue.values || [];
      for (const entry of values) {
        const f = entry.mapValue?.fields;
        const id = (f?.id?.stringValue || "").trim();
        const title = (f?.label?.stringValue || "").trim().slice(0, 60);
        const rawAmount = Number(f?.priceUgx?.integerValue ?? f?.priceUgx?.doubleValue);
        if (!id || !title || !Number.isInteger(rawAmount) || rawAmount < 1) continue;
        const accessType = inferServerPlanAccessType(id, f?.accessType?.stringValue);
        const hasDurationField = f?.durationMinutes !== void 0;
        const rawDuration = Number(
          f?.durationMinutes?.integerValue ?? f?.durationMinutes?.doubleValue
        );
        const durationMinutes = Number.isInteger(rawDuration) && rawDuration > 0 && rawDuration <= 5256e3 ? rawDuration : hasDurationField && rawDuration === 0 ? 0 : accessType === "timed" || accessType === "per-movie" ? getServerDefaultDurationMinutes(id) : void 0;
        dynamicCatalog[id] = {
          id,
          title,
          label: `${title} \xB7 ${rawAmount.toLocaleString()} UGX`.slice(0, 80),
          amountUgx: rawAmount,
          accessType,
          ...durationMinutes !== void 0 ? { durationMinutes } : {}
        };
      }
      if (shouldInjectDefaultAgent && Object.keys(dynamicCatalog).length > 0) {
        const existingAgent = Object.values(dynamicCatalog).find(
          (plan) => plan.id === "agent" || plan.title.toLowerCase().includes("agent")
        );
        if (!existingAgent) {
          dynamicCatalog.agent = buildDefaultCatalog().agent;
        } else if (existingAgent.durationMinutes === 43200) {
          existingAgent.durationMinutes = 4320;
        }
      }
      return dynamicCatalog;
    }
    const isStaleLegacyPerMovie = !Number.isFinite(updatedAtMs) || updatedAtMs < Date.UTC(2026, 11, 11, 1, 0, 0);
    const legacyScalarCatalog = {};
    const scalarConfigs = [
      {
        id: "watch-4h",
        title: "Watch Only (4h)",
        accessType: "timed",
        durationMinutes: 240,
        field: docData.fields?.thirtyMinsUgx
      },
      {
        id: "per-movie",
        title: "Per Movie",
        accessType: "per-movie",
        durationMinutes: 1440,
        field: docData.fields?.perMovieUgx
      },
      {
        id: "agent",
        title: DEFAULT_PLAN_CATALOG.agent.title,
        accessType: DEFAULT_PLAN_CATALOG.agent.accessType,
        durationMinutes: DEFAULT_PLAN_CATALOG.agent.durationMinutes,
        field: docData.fields?.allMoviesUgx
      },
      {
        id: "music-upload",
        title: "Music Upload Pass",
        accessType: "music-upload",
        field: docData.fields?.musicUploadUgx
      }
    ];
    for (const cfg of scalarConfigs) {
      let amt = Math.round(Number(cfg.field?.integerValue ?? cfg.field?.doubleValue));
      if (!Number.isInteger(amt) || amt < 1) continue;
      if (cfg.id === "per-movie" && isStaleLegacyPerMovie) {
        amt = 3500;
      }
      legacyScalarCatalog[cfg.id] = {
        id: cfg.id,
        title: cfg.title,
        label: `${cfg.title} \xB7 ${amt.toLocaleString()} UGX`.slice(0, 80),
        amountUgx: amt,
        accessType: cfg.accessType,
        ...cfg.durationMinutes ? { durationMinutes: cfg.durationMinutes } : {}
      };
    }
    if (Object.keys(legacyScalarCatalog).length > 0) {
      if (shouldInjectDefaultAgent && !Object.hasOwn(legacyScalarCatalog, "agent")) {
        legacyScalarCatalog.agent = buildDefaultCatalog().agent;
      }
      return legacyScalarCatalog;
    }
    return buildDefaultCatalog();
  } catch {
    return buildDefaultCatalog();
  }
}
async function requestPesapalToken(baseUrl) {
  const { credentials: creds } = await getPesapalCredentialState();
  if (!creds) {
    throw new Error(
      "Pesapal API credentials are not configured. Set PESAPAL_CONSUMER_KEY and PESAPAL_CONSUMER_SECRET, or provide API_KEY_4 and API_KEY_2_3."
    );
  }
  const res = await fetch(`${baseUrl}/api/Auth/RequestToken`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      consumer_key: creds.consumerKey,
      consumer_secret: creds.consumerSecret
    })
  });
  const data = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(
      data.error?.message || data.message || `Pesapal auth failed (${res.status})`
    );
  }
  return data.token;
}
async function ensureIpnRegistered(token, origin, baseUrl) {
  const ipnUrl = `${origin}/api/pesapal/ipn`;
  if (cachedIpnId && cachedIpnUrl === ipnUrl && cachedIpnBaseUrl === baseUrl) {
    return cachedIpnId;
  }
  const res = await fetch(`${baseUrl}/api/URLSetup/RegisterIPN`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      url: ipnUrl,
      ipn_notification_type: "POST"
    })
  });
  const data = await res.json();
  if (!res.ok || !data.ipn_id) {
    throw new Error(
      data.error?.message || data.message || `Failed to register Pesapal IPN (${res.status})`
    );
  }
  cachedIpnId = data.ipn_id;
  cachedIpnUrl = ipnUrl;
  cachedIpnBaseUrl = baseUrl;
  return data.ipn_id;
}
function resolvePublicOrigin(req) {
  const appUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (appUrl && /^https?:\/\//i.test(appUrl) && !appUrl.includes("MY_APP_URL")) {
    return appUrl;
  }
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "wanluomovies.com").split(",")[0].trim();
  return `${proto || "https"}://${host || "wanluomovies.com"}`;
}
async function createServerApp(withFrontend = false, httpServer) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  const securityShield = createSecurityShield();
  const paymentReplayGuard = createReplayGuard();
  app.use(applySecurityHeaders);
  app.use(securityShield.shieldMiddleware);
  app.use("/uploads", (req, res, next) => {
    const ext = path2.extname(req.path).toLowerCase();
    const isMediaStreamOrAudio = Boolean(ext) && (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext));
    if (isMediaStreamOrAudio && isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site media hotlinking is not allowed." });
      return;
    }
    const allowedOrigin = getAllowedCorsOrigin(req);
    if (allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.setHeader("Vary", "Origin");
    }
    if ((req.method === "GET" || req.method === "HEAD") && (ext === ".mpg" || ext === ".mpeg" || ext === ".m2p" || ext === ".m2v" || ext === ".vob")) {
      const requestedName = decodeURIComponent(req.path).replace(/^\/+/, "");
      const localPath = path2.resolve(UPLOADS_DIR, requestedName);
      if (localPath.startsWith(UPLOADS_DIR + path2.sep) && fs2.existsSync(localPath) && fs2.statSync(localPath).isFile()) {
        const mp4Name = `${path2.basename(localPath, ext)}.mp4`;
        if (req.method === "HEAD") {
          res.status(200);
          res.setHeader("Content-Type", "video/mp4");
          res.setHeader("Content-Disposition", `inline; filename="${mp4Name}"`);
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.end();
          return;
        }
        const ffmpegBin = [
          (process.env.FFMPEG_PATH || "").trim(),
          "/usr/bin/ffmpeg",
          "/usr/local/bin/ffmpeg",
          "/bin/ffmpeg"
        ].find((p) => p && fs2.existsSync(p)) || "ffmpeg";
        const ffmpeg = spawn(
          ffmpegBin,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-fflags",
            "+genpts",
            "-err_detect",
            "ignore_err",
            "-i",
            localPath,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-ac",
            "2",
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-f",
            "mp4",
            "pipe:1"
          ],
          { stdio: ["ignore", "pipe", "ignore"] }
        );
        res.on("close", () => {
          if (!res.writableEnded && !ffmpeg.killed) ffmpeg.kill("SIGKILL");
        });
        let sentHeaders = false;
        ffmpeg.stdout.once("data", (chunk) => {
          sentHeaders = true;
          res.status(200);
          res.setHeader("Content-Type", "video/mp4");
          res.setHeader("Content-Disposition", `inline; filename="${mp4Name}"`);
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("Cache-Control", "private, no-store");
          if (!res.writableEnded) res.write(chunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on("error", () => {
          if (!sentHeaders && !res.headersSent) next();
          else if (!res.writableEnded) res.end();
        });
        ffmpeg.on("close", () => {
          if (!sentHeaders && !res.headersSent) next();
          else if (!res.writableEnded) res.end();
        });
        return;
      }
    }
    next();
  });
  app.use(
    "/uploads",
    express.static(UPLOADS_DIR, {
      maxAge: "7d",
      setHeaders: (res, filePath) => {
        const ext = path2.extname(filePath).toLowerCase();
        const base = path2.basename(filePath).toLowerCase();
        const inferred = inferContentTypeFromExt(
          ext,
          base.startsWith("audio-") ? "audio" : void 0
        );
        if (inferred !== "application/octet-stream") {
          res.setHeader("Content-Type", inferred);
        }
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        res.setHeader("X-Content-Type-Options", "nosniff");
      }
    })
  );
  app.use("/uploads", (req, res) => {
    const ext = path2.extname(req.path).toLowerCase();
    if (ext && ALLOWED_AUDIO_EXTS.has(ext)) {
      res.status(404).json({ error: "Uploaded audio file not found." });
      return;
    }
    if (ext && ALLOWED_VIDEO_EXTS.has(ext)) {
      res.status(404).json({ error: "Uploaded video file not found." });
      return;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#101721"/>
          <stop offset="100%" stop-color="#070b09"/>
        </linearGradient>
      </defs>
      <rect width="800" height="1200" fill="url(#bg)"/>
      <circle cx="400" cy="500" r="80" fill="#00e2a1" fill-opacity="0.15"/>
      <path d="M370 460L450 500L370 540V460Z" fill="#00e2a1"/>
      <text x="400" y="660" font-family="system-ui, sans-serif" font-size="32" font-weight="700" fill="#f4f8f6" text-anchor="middle">Wanluomovies</text>
      <text x="400" y="710" font-family="system-ui, sans-serif" font-size="20" fill="#929d97" text-anchor="middle">Media Asset Ready</text>
    </svg>`;
    res.setHeader("Content-Type", "image/svg+xml");
    const allowedOrigin = getAllowedCorsOrigin(req);
    if (allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.status(200).send(svg);
  });
  app.post("/api/auth/firebase-bridge", async (req, res) => {
    const neonToken = extractBearerHeaderOnly(req);
    if (!neonToken) {
      res.status(401).json({ error: "Authentication bearer token is required." });
      return;
    }
    const neonUser = await verifyNeonAuthJwt(neonToken);
    if (!neonUser) {
      res.status(401).json({ error: "Invalid or expired authentication token." });
      return;
    }
    try {
      const adminApp = getOrInitFirebaseAdminApp();
      const developerClaims = {
        email_verified: neonUser.emailVerified,
        neon_auth: true
      };
      if (neonUser.email) developerClaims.email = neonUser.email;
      if (neonUser.displayName) developerClaims.name = neonUser.displayName;
      const customToken = await getFirebaseAdminAuth(adminApp).createCustomToken(
        neonUser.uid,
        developerClaims
      );
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ customToken, uid: neonUser.uid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to mint Firestore bridge token.";
      console.warn("[auth] Firebase custom-token bridge unavailable:", msg);
      res.status(503).json({
        error: "firestore_bridge_unavailable",
        message: "Sign-in succeeded, but minting a Firebase custom token requires iam.serviceAccounts.signBlob permission on your runtime service account."
      });
    }
  });
  registerNeonFirestoreRoutes(app, {
    verifyCaller: verifyFirebaseToken,
    isServerRootOwner,
    getAdminFirestore,
    bootstrappedAdminEmails: BOOTSTRAPPED_ADMIN_EMAILS
  });
  app.get("/api/media/download/:filename", (req, res) => {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site media downloads are blocked." });
      return;
    }
    const rawName = String(req.params.filename || "").trim();
    if (!rawName || rawName.startsWith(".") || rawName.includes("..") || rawName.includes("/") || rawName.includes("\\") || /[\x00-\x1f\x7f]/.test(rawName)) {
      res.status(400).json({ error: "Invalid media filename." });
      return;
    }
    const resolved = path2.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path2.sep) || !fs2.existsSync(resolved)) {
      const ext2 = path2.extname(rawName).toLowerCase();
      if (ALLOWED_IMAGE_EXTS.has(ext2)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
          <defs>
            <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#101721"/>
              <stop offset="100%" stop-color="#070b09"/>
            </linearGradient>
          </defs>
          <rect width="800" height="1200" fill="url(#bg)"/>
          <circle cx="400" cy="500" r="80" fill="#00e2a1" fill-opacity="0.15"/>
          <path d="M370 460L450 500L370 540V460Z" fill="#00e2a1"/>
          <text x="400" y="660" font-family="system-ui, sans-serif" font-size="32" font-weight="700" fill="#f4f8f6" text-anchor="middle">Wanluomovies</text>
          <text x="400" y="710" font-family="system-ui, sans-serif" font-size="20" fill="#929d97" text-anchor="middle">Media Asset Ready</text>
        </svg>`;
        res.setHeader("Content-Type", "image/svg+xml");
        const allowedOrigin = getAllowedCorsOrigin(req);
        if (allowedOrigin) {
          res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
          res.setHeader("Vary", "Origin");
        }
        res.status(200).send(svg);
        return;
      }
      res.status(404).json({ error: "Media file not found." });
      return;
    }
    const ext = path2.extname(rawName);
    const downloadName = sanitizeDownloadFilename(String(req.query.name || ""), rawName, ext);
    res.download(resolved, downloadName);
  });
  app.get("/api/audio/download/:filename", (req, res) => {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site audio downloads are blocked." });
      return;
    }
    const rawName = String(req.params.filename || "").trim();
    if (!rawName || !/^[a-zA-Z0-9._-]+\.(mp3|wav|aac|m4a|flac|ogg)$/i.test(rawName)) {
      res.status(400).json({ error: "Invalid audio filename." });
      return;
    }
    const candidateDirs = [
      path2.join(__dirname, "public", "audio"),
      path2.join(__dirname, "dist", "audio")
    ];
    let resolvedFile = null;
    for (const dir of candidateDirs) {
      const candidate = path2.resolve(dir, rawName);
      if (candidate.startsWith(dir + path2.sep) && fs2.existsSync(candidate)) {
        resolvedFile = candidate;
        break;
      }
    }
    if (!resolvedFile) {
      res.status(404).json({ error: "Audio file not found." });
      return;
    }
    const ext = path2.extname(rawName);
    const downloadName = sanitizeDownloadFilename(String(req.query.name || ""), rawName, ext);
    res.download(resolvedFile, downloadName);
  });
  const DOWNLOAD_TICKET_FALLBACK_SECRET = crypto2.randomBytes(32).toString("hex");
  function getDownloadTicketSigningKey() {
    const base = (process.env.GATEWAY_SECRETS_KEY || "").trim() || (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim() || firebaseApiKey || DOWNLOAD_TICKET_FALLBACK_SECRET;
    return Buffer.from(
      crypto2.hkdfSync("sha256", Buffer.from(base, "utf8"), "wanluomovies-download-ticket-v1", "hmac-sha256", 32)
    );
  }
  function createSignedDownloadTicket(payload, ttlMs = 15 * 60 * 1e3) {
    const full = {
      ...payload,
      disposition: payload.disposition === "inline" ? "inline" : "attachment",
      exp: Date.now() + ttlMs
    };
    const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
    const sig = crypto2.createHmac("sha256", getDownloadTicketSigningKey()).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  }
  function verifySignedDownloadTicket(rawTicket, expectedDisposition) {
    const parts = rawTicket.split(".");
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;
    const expectedSig = crypto2.createHmac("sha256", getDownloadTicketSigningKey()).update(encoded).digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto2.timingSafeEqual(a, b)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8")
      );
      if (!parsed || typeof parsed.uid !== "string" || typeof parsed.url !== "string" || typeof parsed.filename !== "string" || typeof parsed.contentType !== "string" || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
        return null;
      }
      const disposition = parsed.disposition === "inline" ? "inline" : "attachment";
      if (expectedDisposition && disposition !== expectedDisposition) {
        return null;
      }
      return {
        ...parsed,
        disposition
      };
    } catch {
      return null;
    }
  }
  function isNonDownloadableStreamUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "youtu.be" || host === "www.youtube-nocookie.com" || host === "youtube-nocookie.com") {
        return true;
      }
      if (/\.m3u8$/i.test(decodeURIComponent(parsed.pathname))) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  function extractGoogleDriveConfirmUrl(html, baseUrl) {
    const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
    let formMatch;
    while ((formMatch = formRegex.exec(html)) !== null) {
      const formAttrs = parseHtmlTagAttributes(formMatch[1] || "");
      const action = formAttrs.action || "";
      const isDownloadForm = formAttrs.id === "download-form" || /usercontent\.google\.com\/download|\/uc\b/i.test(action);
      if (!isDownloadForm || !action) continue;
      try {
        const actionUrl = new URL(action, baseUrl);
        const inputRegex = /<input\b[^>]*>/gi;
        let inputMatch;
        while ((inputMatch = inputRegex.exec(formMatch[2] || "")) !== null) {
          const attrs = parseHtmlTagAttributes(inputMatch[0]);
          if (attrs.name && attrs.value !== void 0) {
            actionUrl.searchParams.set(attrs.name, attrs.value);
          }
        }
        if (actionUrl.protocol === "https:" || actionUrl.protocol === "http:") {
          return actionUrl.toString();
        }
      } catch {
      }
    }
    const anchorRegex = /<a\b([^>]*)>/gi;
    let anchorMatch;
    while ((anchorMatch = anchorRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(anchorMatch[1] || "");
      if (attrs.href && (attrs.id === "uc-download-link" || /drive\.usercontent\.google\.com\/download\?/i.test(attrs.href) || /\/uc\b/i.test(attrs.href) && /[?&]confirm=/i.test(attrs.href))) {
        try {
          const linkUrl = new URL(attrs.href, baseUrl);
          if (linkUrl.protocol === "https:" || linkUrl.protocol === "http:") {
            return linkUrl.toString();
          }
        } catch {
        }
      }
    }
    const jsonDownloadMatch = /"downloadUrl"\s*:\s*"((?:https?:\\\/\\\/|https?:\/\/)[^"]+)"/i.exec(html);
    if (jsonDownloadMatch?.[1]) {
      try {
        const unescaped = jsonDownloadMatch[1].replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
        const parsed = new URL(unescaped);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          return parsed.toString();
        }
      } catch {
      }
    }
    return null;
  }
  function extractDirectVideoUrlFromHtml(html, baseUrl) {
    const candidates = [];
    const addCandidate = (raw) => {
      const cleaned = (raw || "").replace(/&amp;/gi, "&").replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/").trim();
      if (!cleaned || cleaned.startsWith("data:") || cleaned.startsWith("blob:") || cleaned.startsWith("javascript:")) {
        return;
      }
      candidates.push(cleaned);
    };
    const metaRegex = /<meta\b[^>]*>/gi;
    let metaMatch;
    while ((metaMatch = metaRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(metaMatch[0]);
      const key = (attrs.property || attrs.name || "").toLowerCase();
      if (key === "og:video:secure_url" || key === "og:video:url" || key === "og:video" || key === "twitter:player:stream") {
        addCandidate(attrs.content);
      }
    }
    const mediaTagRegex = /<(?:video|source)\b[^>]*>/gi;
    let mediaMatch;
    while ((mediaMatch = mediaTagRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(mediaMatch[0]);
      if (attrs.src) {
        addCandidate(attrs.src);
      }
    }
    const anchorRegex = /<a\b[^>]*>/gi;
    let anchorMatch;
    while ((anchorMatch = anchorRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(anchorMatch[0]);
      if (!attrs.href) continue;
      if (attrs.id === "downloadButton" || /\.(mp4|webm|mkv|mov|m4v|avi|wmv|flv|ts|mpg|mpeg|3gp|ogv)(?:[?#]|$)/i.test(attrs.href)) {
        addCandidate(attrs.href);
      }
    }
    for (const candidate of candidates) {
      try {
        const resolved = new URL(candidate, baseUrl);
        if (resolved.protocol === "https:" || resolved.protocol === "http:") {
          return resolved.toString();
        }
      } catch {
      }
    }
    return null;
  }
  function extractFilenameFromContentDisposition(contentDisposition) {
    if (!contentDisposition) return null;
    const utfMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^";\r\n]+)/i.exec(contentDisposition);
    if (utfMatch?.[1]) {
      try {
        return decodeURIComponent(utfMatch[1].trim());
      } catch {
        return utfMatch[1].trim();
      }
    }
    const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/i.exec(contentDisposition);
    if (quotedMatch?.[1]) return quotedMatch[1].trim();
    const bareMatch = /filename\s*=\s*([^";\r\n]+)/i.exec(contentDisposition);
    return bareMatch?.[1]?.trim() || null;
  }
  function isMpegMagicBytes(head) {
    if (head.length < 4) return false;
    if (head.length >= 8 && head.subarray(4, 8).toString("ascii") === "ftyp") {
      return false;
    }
    if (head[0] === 0 && head[1] === 0 && head[2] === 1 && (head[3] === 186 || head[3] === 179)) {
      return true;
    }
    if (head.length >= 377 && head[0] === 71 && head[188] === 71 && head[376] === 71) {
      return true;
    }
    if (head.length >= 389 && head[4] === 71 && head[196] === 71 && head[388] === 71) {
      return true;
    }
    return false;
  }
  function isMpgExtOrMime(ext, contentType, filename, rawUrl) {
    const lowerExt = (ext || "").toLowerCase();
    const lowerMime = (contentType || "").toLowerCase().split(";")[0].trim();
    if (lowerExt === ".mpg" || lowerExt === ".mpeg" || lowerExt === ".m2p" || lowerExt === ".m2v" || lowerExt === ".vob" || lowerExt === ".ts" || lowerExt === ".m2ts" || lowerExt === ".mts") {
      return true;
    }
    if (lowerMime === "video/mpeg" || lowerMime === "video/mpg" || lowerMime === "video/x-mpeg" || lowerMime === "video/x-mpg" || lowerMime === "video/mpeg2" || lowerMime === "video/mp2t" || lowerMime === "video/mp2p") {
      return true;
    }
    if (filename && /\.(mpg|mpeg|m2p|m2v|vob|m2ts|mts)$/i.test(filename.trim())) {
      return true;
    }
    if (rawUrl && /\.(mpg|mpeg|m2p|m2v|vob)(?:[?#]|$)/i.test(rawUrl.trim())) {
      return true;
    }
    return false;
  }
  function replaceVideoExtWithMp4(rawName) {
    const cleaned = rawName.trim();
    if (!cleaned) return "wanluomovies-video.mp4";
    if (cleaned.toLowerCase().endsWith(".mp4")) return cleaned;
    const replaced = cleaned.replace(
      /\.(mpg|mpeg|m2p|m2v|vob|ts|m2ts|mts|mkv|avi|wmv|flv|f4v|asf|divx|mov|3gp|3g2)$/i,
      ".mp4"
    );
    return replaced.toLowerCase().endsWith(".mp4") ? replaced : `${replaced}.mp4`;
  }
  function inferDownloadExtFromHeadersAndUrl(contentDisposition, resolvedUrl, contentType, mediaKind) {
    const cdFilename = extractFilenameFromContentDisposition(contentDisposition);
    if (cdFilename) {
      const ext = path2.extname(cdFilename).toLowerCase();
      if (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext) || ext === ".mkv") {
        return ext;
      }
    }
    try {
      const parsed = new URL(resolvedUrl);
      const ext = path2.extname(decodeURIComponent(parsed.pathname)).toLowerCase();
      if (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext) || ext === ".mkv") {
        return ext;
      }
    } catch {
    }
    const mime = contentType.toLowerCase().split(";")[0].trim();
    const mimeToExt = {
      "video/mp4": ".mp4",
      "video/webm": ".webm",
      "video/quicktime": ".mov",
      "video/x-m4v": ".m4v",
      "video/x-matroska": ".mkv",
      "video/ogg": ".ogg",
      "video/mpeg": ".mpg",
      "video/mpg": ".mpg",
      "video/x-mpeg": ".mpg",
      "video/x-mpg": ".mpg",
      "video/mpeg2": ".mpg",
      "video/mp2t": ".ts",
      "video/mp2p": ".mpg",
      "video/x-msvideo": ".avi",
      "video/avi": ".avi",
      "video/x-flv": ".flv",
      "video/x-ms-wmv": ".wmv",
      "audio/mpeg": ".mp3",
      "audio/mp3": ".mp3",
      "audio/mp4": ".m4a",
      "audio/aac": ".aac",
      "audio/wav": ".wav",
      "audio/flac": ".flac",
      "audio/ogg": ".ogg"
    };
    return mimeToExt[mime] || (mediaKind === "audio" ? ".mp3" : ".mp4");
  }
  async function openExternalMediaStream(rawUrl, options = {}) {
    let currentUrl = rawUrl.trim();
    const cookieJar = /* @__PURE__ */ new Map();
    if (options.cookieHeader) {
      for (const part of options.cookieHeader.split(";")) {
        const idx = part.indexOf("=");
        if (idx > 0) {
          cookieJar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
        }
      }
    }
    for (let hop = 0; hop < 7; hop += 1) {
      const validatedUrl = await assertPublicExternalUrl(currentUrl);
      const cookieHeader = Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
      const headers = {
        Accept: "*/*",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      };
      if (options.rangeHeader) headers.Range = options.rangeHeader;
      if (cookieHeader) headers.Cookie = cookieHeader;
      const connectController = new AbortController();
      const onExternalAbort = () => connectController.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          connectController.abort();
        } else {
          options.signal.addEventListener("abort", onExternalAbort, { once: true });
        }
      }
      const connectTimer = setTimeout(
        () => connectController.abort(),
        options.connectTimeoutMs ?? 2e4
      );
      let upstream;
      try {
        upstream = await fetch(validatedUrl.toString(), {
          method: "GET",
          redirect: "manual",
          headers,
          signal: connectController.signal
        });
      } finally {
        clearTimeout(connectTimer);
        if (options.signal) {
          options.signal.removeEventListener("abort", onExternalAbort);
        }
      }
      const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
      for (const rawCookie of setCookies) {
        const pair = rawCookie.split(";")[0]?.trim();
        const eqIdx = pair ? pair.indexOf("=") : -1;
        if (pair && eqIdx > 0) {
          cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      }
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get("location");
        await upstream.body?.cancel().catch(() => void 0);
        if (!location) {
          throw new Error("Upstream redirect missing Location header.");
        }
        currentUrl = new URL(location, validatedUrl).toString();
        continue;
      }
      const contentType = (upstream.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
      const mergedCookieHeader = Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
      return {
        upstream,
        finalUrl: validatedUrl.toString(),
        contentType,
        cookieHeader: mergedCookieHeader
      };
    }
    throw new Error("Too many redirects while resolving video file.");
  }
  const resolvedExternalTargetCache = /* @__PURE__ */ new Map();
  function normalizeExternalDownloadCandidateUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (host === "dropbox.com" || host === "www.dropbox.com") {
        parsed.searchParams.delete("raw");
        parsed.searchParams.set("dl", "1");
        return parsed.toString();
      }
      if (host === "pixeldrain.com" || host === "www.pixeldrain.com") {
        const match = /^\/u\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
        if (match?.[1]) {
          return `https://pixeldrain.com/api/file/${encodeURIComponent(match[1])}`;
        }
      }
      if (host === "onedrive.live.com" || host === "1drv.ms") {
        parsed.searchParams.set("download", "1");
        return parsed.toString();
      }
      return rawUrl.trim();
    } catch {
      return rawUrl.trim();
    }
  }
  async function resolveExternalDownloadTarget(rawUrl, mediaKind, options = {}) {
    if (isGoogleDriveFolderUrl(rawUrl)) {
      throw new Error(
        "This title links to a Google Drive folder instead of a direct video file."
      );
    }
    if (isNonDownloadableStreamUrl(rawUrl)) {
      throw new Error(
        "This title streams via YouTube or HLS and does not have a downloadable video file."
      );
    }
    const cacheKey = `${mediaKind}:${rawUrl.trim()}`;
    if (!options.bypassCache) {
      const cached = resolvedExternalTargetCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
    }
    const cacheAndReturn = (result) => {
      if (resolvedExternalTargetCache.size > 200) {
        const now = Date.now();
        for (const [k, v] of resolvedExternalTargetCache.entries()) {
          if (v.expiresAt <= now) resolvedExternalTargetCache.delete(k);
        }
      }
      resolvedExternalTargetCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + 5 * 60 * 1e3
      });
      return result;
    };
    const driveFileId = extractGoogleDriveFileId(rawUrl);
    let driveResourceKey = "";
    if (driveFileId) {
      try {
        driveResourceKey = new URL(rawUrl.trim()).searchParams.get("resourcekey") || "";
      } catch {
        driveResourceKey = "";
      }
    }
    const rkParam = driveResourceKey ? `&resourcekey=${encodeURIComponent(driveResourceKey)}` : "";
    const candidates = driveFileId ? [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t${rkParam}`,
      `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(driveFileId)}${rkParam}`
    ] : [normalizeExternalDownloadCandidateUrl(rawUrl)];
    let lastError = "Unable to reach video download URL.";
    for (const candidate of candidates) {
      try {
        let probe = await openExternalMediaStream(candidate, {
          rangeHeader: "bytes=0-0",
          connectTimeoutMs: 12e3
        });
        if (probe.upstream.status === 416 || probe.upstream.status === 400 || probe.upstream.status === 403 || probe.upstream.status === 405 || probe.upstream.status === 501) {
          await probe.upstream.body?.cancel().catch(() => void 0);
          probe = await openExternalMediaStream(candidate, { connectTimeoutMs: 12e3 });
        }
        if (probe.finalUrl.includes("accounts.google.com")) {
          await probe.upstream.body?.cancel().catch(() => void 0);
          throw new Error(
            'This Google Drive video is private. Ask the admin to share it with "Anyone with the link".'
          );
        }
        if (probe.contentType.includes("text/html") || probe.contentType.includes("application/xhtml+xml")) {
          const { buffer } = await readStreamWithLimit(probe.upstream.body, 512 * 1024);
          const html = buffer.toString("utf8");
          if (driveFileId) {
            const confirmedUrl = extractGoogleDriveConfirmUrl(html, probe.finalUrl);
            if (confirmedUrl) {
              let confirmedProbe = await openExternalMediaStream(confirmedUrl, {
                rangeHeader: "bytes=0-0",
                cookieHeader: probe.cookieHeader,
                connectTimeoutMs: 12e3
              });
              if (confirmedProbe.upstream.status === 416 || confirmedProbe.upstream.status === 400 || confirmedProbe.upstream.status === 403 || confirmedProbe.upstream.status === 405 || confirmedProbe.upstream.status === 501) {
                await confirmedProbe.upstream.body?.cancel().catch(() => void 0);
                confirmedProbe = await openExternalMediaStream(confirmedUrl, {
                  cookieHeader: probe.cookieHeader,
                  connectTimeoutMs: 12e3
                });
              }
              if (confirmedProbe.finalUrl.includes("accounts.google.com")) {
                await confirmedProbe.upstream.body?.cancel().catch(() => void 0);
                throw new Error(
                  'This Google Drive video is private. Ask the admin to share it with "Anyone with the link".'
                );
              }
              const confirmedIsHtml = confirmedProbe.contentType.includes("text/html") || confirmedProbe.contentType.includes("application/xhtml+xml");
              if ((confirmedProbe.upstream.ok || confirmedProbe.upstream.status === 206) && !confirmedIsHtml) {
                const cdName2 = extractFilenameFromContentDisposition(
                  confirmedProbe.upstream.headers.get("content-disposition")
                );
                let ext2 = inferDownloadExtFromHeadersAndUrl(
                  confirmedProbe.upstream.headers.get("content-disposition"),
                  confirmedProbe.finalUrl,
                  confirmedProbe.contentType,
                  mediaKind
                );
                let resolvedMime2 = normalizeMediaContentType(
                  confirmedProbe.contentType,
                  ext2,
                  mediaKind
                );
                let isMpg2 = mediaKind === "video" && isMpgExtOrMime(ext2, resolvedMime2, cdName2, rawUrl);
                if (!isMpg2 && mediaKind === "video" && confirmedProbe.upstream.body) {
                  const sniff = await readStreamWithLimit(confirmedProbe.upstream.body, 512).catch(
                    () => ({ buffer: Buffer.alloc(0), truncated: false })
                  );
                  if (isMpegMagicBytes(sniff.buffer)) {
                    isMpg2 = true;
                    ext2 = ".mpg";
                    resolvedMime2 = "video/mpeg";
                  }
                } else {
                  await confirmedProbe.upstream.body?.cancel().catch(() => void 0);
                }
                return cacheAndReturn({
                  resolvedUrl: confirmedProbe.finalUrl,
                  contentType: resolvedMime2,
                  ext: ext2,
                  isMpg: isMpg2,
                  ...cdName2 ? { originalFilename: cdName2 } : {},
                  ...confirmedProbe.cookieHeader ? { cookieHeader: confirmedProbe.cookieHeader } : {}
                });
              }
              await confirmedProbe.upstream.body?.cancel().catch(() => void 0);
            }
            if (/too many users have viewed or downloaded|quota exceeded/i.test(html)) {
              throw new Error(
                "Google Drive download quota is temporarily full for this file. Please try again later."
              );
            }
          }
          const extractedVideoUrl = !driveFileId ? extractDirectVideoUrlFromHtml(html, probe.finalUrl) : null;
          if (extractedVideoUrl && extractedVideoUrl !== probe.finalUrl) {
            let extractedProbe = await openExternalMediaStream(extractedVideoUrl, {
              rangeHeader: "bytes=0-0",
              cookieHeader: probe.cookieHeader,
              connectTimeoutMs: 12e3
            });
            if (extractedProbe.upstream.status === 416 || extractedProbe.upstream.status === 400 || extractedProbe.upstream.status === 403 || extractedProbe.upstream.status === 405 || extractedProbe.upstream.status === 501) {
              await extractedProbe.upstream.body?.cancel().catch(() => void 0);
              extractedProbe = await openExternalMediaStream(extractedVideoUrl, {
                cookieHeader: probe.cookieHeader,
                connectTimeoutMs: 12e3
              });
            }
            const extractedIsHtml = extractedProbe.contentType.includes("text/html") || extractedProbe.contentType.includes("application/xhtml+xml");
            if ((extractedProbe.upstream.ok || extractedProbe.upstream.status === 206) && !extractedIsHtml) {
              const cdName2 = extractFilenameFromContentDisposition(
                extractedProbe.upstream.headers.get("content-disposition")
              );
              let ext2 = inferDownloadExtFromHeadersAndUrl(
                extractedProbe.upstream.headers.get("content-disposition"),
                extractedProbe.finalUrl,
                extractedProbe.contentType,
                mediaKind
              );
              let resolvedMime2 = normalizeMediaContentType(
                extractedProbe.contentType,
                ext2,
                mediaKind
              );
              let isMpg2 = mediaKind === "video" && isMpgExtOrMime(ext2, resolvedMime2, cdName2, rawUrl);
              if (!isMpg2 && mediaKind === "video" && extractedProbe.upstream.body) {
                const sniff = await readStreamWithLimit(extractedProbe.upstream.body, 512).catch(
                  () => ({ buffer: Buffer.alloc(0), truncated: false })
                );
                if (isMpegMagicBytes(sniff.buffer)) {
                  isMpg2 = true;
                  ext2 = ".mpg";
                  resolvedMime2 = "video/mpeg";
                }
              } else {
                await extractedProbe.upstream.body?.cancel().catch(() => void 0);
              }
              return cacheAndReturn({
                resolvedUrl: extractedProbe.finalUrl,
                contentType: resolvedMime2,
                ext: ext2,
                isMpg: isMpg2,
                ...cdName2 ? { originalFilename: cdName2 } : {},
                ...extractedProbe.cookieHeader ? { cookieHeader: extractedProbe.cookieHeader } : {}
              });
            }
            await extractedProbe.upstream.body?.cancel().catch(() => void 0);
          }
          lastError = "This video link returned a webpage instead of a direct video file.";
          continue;
        }
        if (!probe.upstream.ok && probe.upstream.status !== 206) {
          await probe.upstream.body?.cancel().catch(() => void 0);
          lastError = `Video server returned status ${probe.upstream.status}.`;
          continue;
        }
        if (probe.contentType.includes("mpegurl") || probe.contentType.includes("dash+xml")) {
          await probe.upstream.body?.cancel().catch(() => void 0);
          throw new Error(
            "This title uses a streaming playlist and cannot be downloaded as a single video file."
          );
        }
        const cdName = extractFilenameFromContentDisposition(
          probe.upstream.headers.get("content-disposition")
        );
        let ext = inferDownloadExtFromHeadersAndUrl(
          probe.upstream.headers.get("content-disposition"),
          probe.finalUrl,
          probe.contentType,
          mediaKind
        );
        let resolvedMime = normalizeMediaContentType(probe.contentType, ext, mediaKind);
        let isMpg = mediaKind === "video" && isMpgExtOrMime(ext, resolvedMime, cdName, rawUrl);
        if (!isMpg && mediaKind === "video" && probe.upstream.body) {
          const sniff = await readStreamWithLimit(probe.upstream.body, 512).catch(
            () => ({ buffer: Buffer.alloc(0), truncated: false })
          );
          if (isMpegMagicBytes(sniff.buffer)) {
            isMpg = true;
            ext = ".mpg";
            resolvedMime = "video/mpeg";
          }
        } else {
          await probe.upstream.body?.cancel().catch(() => void 0);
        }
        return cacheAndReturn({
          resolvedUrl: probe.finalUrl,
          contentType: resolvedMime,
          ext,
          isMpg,
          ...cdName ? { originalFilename: cdName } : {},
          ...probe.cookieHeader ? { cookieHeader: probe.cookieHeader } : {}
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
        if (lastError.includes("private") || lastError.includes("quota") || lastError.includes("playlist") || lastError.includes("YouTube") || lastError.includes("folder")) {
          throw new Error(lastError);
        }
      }
    }
    throw new Error(lastError);
  }
  app.post(
    "/api/media/download-ticket",
    express.json({ limit: "32kb" }),
    securityShield.bodyInspectionMiddleware,
    async (req, res) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: "Please log in to download this video." });
          return;
        }
        if (authResult.user.signInProvider === "anonymous") {
          res.status(403).json({ error: "Please log in with Google or email to download." });
          return;
        }
        const body = req.body || {};
        const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
        const rawFilename = typeof body.filename === "string" ? body.filename.trim() : "";
        const mediaKind = body.mediaKind === "audio" ? "audio" : "video";
        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: "A valid media URL is required for download." });
          return;
        }
        const resolved = await resolveExternalDownloadTarget(rawUrl, mediaKind);
        const convertMpgToMp4 = mediaKind === "video" && Boolean(resolved.isMpg);
        const outputExt = convertMpgToMp4 ? ".mp4" : resolved.ext;
        const outputMime = convertMpgToMp4 ? "video/mp4" : resolved.contentType;
        const safeName = sanitizeDownloadFilename(
          convertMpgToMp4 && rawFilename ? replaceVideoExtWithMp4(rawFilename) : rawFilename,
          mediaKind === "audio" ? `wanluomovies-audio${outputExt}` : `wanluomovies-movie${outputExt}`,
          outputExt
        );
        const driveId = extractGoogleDriveFileId(rawUrl);
        const ticket = createSignedDownloadTicket({
          uid: authResult.user.uid,
          url: resolved.resolvedUrl,
          originalUrl: rawUrl,
          mediaKind,
          disposition: "attachment",
          filename: safeName,
          contentType: outputMime,
          sourceExt: resolved.ext,
          ...convertMpgToMp4 ? { forceTranscodeToMp4: true } : {},
          ...resolved.cookieHeader && resolved.cookieHeader.length <= 4096 ? { cookieHeader: resolved.cookieHeader } : {}
        });
        res.json({
          downloadUrl: `/api/media/proxy-download?ticket=${encodeURIComponent(ticket)}`,
          filename: safeName,
          contentType: outputMime,
          convertedToMp4: convertMpgToMp4,
          ...driveId ? {
            mp4Path: `/api/media/drive-mp4/${encodeURIComponent(driveId)}.mp4`
          } : {}
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to prepare video download.";
        const status = message.includes("not allowed") || message.includes("Invalid") || message.includes("folder") ? 400 : message.includes("YouTube") || message.includes("playlist") || message.includes("webpage") ? 422 : 502;
        res.status(status).json({ error: message });
      }
    }
  );
  app.post(
    "/api/media/stream-ticket",
    express.json({ limit: "32kb" }),
    securityShield.bodyInspectionMiddleware,
    async (req, res) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: "Please log in to stream this video." });
          return;
        }
        if (authResult.user.signInProvider === "anonymous") {
          res.status(403).json({ error: "Please log in with Google or email to stream." });
          return;
        }
        const body = req.body || {};
        const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
        const rawFilename = typeof body.filename === "string" ? body.filename.trim() : "";
        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: "A valid media URL is required for streaming." });
          return;
        }
        const resolved = await resolveExternalDownloadTarget(rawUrl, "video");
        const convertMpgToMp4 = Boolean(resolved.isMpg);
        const outputExt = convertMpgToMp4 ? ".mp4" : resolved.ext;
        const outputMime = convertMpgToMp4 ? "video/mp4" : resolved.contentType;
        const safeName = sanitizeDownloadFilename(
          convertMpgToMp4 && rawFilename ? replaceVideoExtWithMp4(rawFilename) : rawFilename,
          `wanluomovies-stream${outputExt}`,
          outputExt
        );
        const driveId = extractGoogleDriveFileId(rawUrl);
        const ticket = createSignedDownloadTicket(
          {
            uid: authResult.user.uid,
            url: resolved.resolvedUrl,
            originalUrl: rawUrl,
            mediaKind: "video",
            disposition: "inline",
            filename: safeName,
            contentType: outputMime,
            sourceExt: resolved.ext,
            ...convertMpgToMp4 ? { forceTranscodeToMp4: true } : {},
            ...resolved.cookieHeader && resolved.cookieHeader.length <= 4096 ? { cookieHeader: resolved.cookieHeader } : {}
          },
          6 * 60 * 60 * 1e3
        );
        res.json({
          streamUrl: `/api/media/proxy-stream?ticket=${encodeURIComponent(ticket)}`,
          contentType: outputMime,
          convertedToMp4: convertMpgToMp4,
          ...driveId ? {
            mp4Path: `/api/media/drive-mp4/${encodeURIComponent(driveId)}.mp4`
          } : {}
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to prepare video stream.";
        const status = message.includes("not allowed") || message.includes("Invalid") || message.includes("folder") ? 400 : message.includes("YouTube") || message.includes("playlist") || message.includes("webpage") ? 422 : 502;
        console.warn(`[media/stream-ticket] failed (HTTP ${status}): ${message.slice(0, 180)}`);
        res.status(status).json({ error: message });
      }
    }
  );
  async function handleProxiedMediaRequest(req, res, expectedDisposition) {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site media streaming is blocked." });
      return;
    }
    const streamAbortController = new AbortController();
    let activeNodeStream = null;
    let activeFfmpeg = null;
    res.on("close", () => {
      if (!res.writableEnded) {
        streamAbortController.abort();
        activeNodeStream?.destroy();
        if (activeFfmpeg && !activeFfmpeg.killed) {
          activeFfmpeg.kill("SIGKILL");
        }
      }
    });
    try {
      const rawTicket = typeof req.query.ticket === "string" ? req.query.ticket.trim() : "";
      const payload = rawTicket ? verifySignedDownloadTicket(rawTicket, expectedDisposition) : null;
      if (!payload) {
        res.status(403).json({
          error: expectedDisposition === "inline" ? "Video stream session expired. Please tap Retry Stream." : "Download link expired or invalid. Please tap Download again."
        });
        return;
      }
      const wantTranscode = payload.mediaKind !== "audio" && (Boolean(payload.forceTranscodeToMp4) || expectedDisposition === "inline" && req.query.transcode === "1");
      const rangeHeader = !wantTranscode && typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range) ? req.headers.range : void 0;
      let activeSourceUrl = payload.url;
      let activeCookieHeader = payload.cookieHeader;
      let streamResult = await openExternalMediaStream(activeSourceUrl, {
        rangeHeader,
        cookieHeader: activeCookieHeader,
        connectTimeoutMs: 35e3,
        signal: streamAbortController.signal
      });
      const needsFallbackReResolve = (streamResult.contentType.includes("text/html") || streamResult.contentType.includes("application/xhtml+xml") || streamResult.upstream.status === 400 || streamResult.upstream.status === 401 || streamResult.upstream.status === 403 || streamResult.upstream.status === 410) && Boolean(payload.originalUrl);
      if (needsFallbackReResolve && payload.originalUrl) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        const refreshed = await resolveExternalDownloadTarget(
          payload.originalUrl,
          payload.mediaKind === "audio" ? "audio" : "video",
          { bypassCache: true }
        );
        activeSourceUrl = refreshed.resolvedUrl;
        activeCookieHeader = refreshed.cookieHeader;
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          rangeHeader,
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35e3,
          signal: streamAbortController.signal
        });
      }
      if (streamResult.upstream.status === 416 && rangeHeader) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35e3,
          signal: streamAbortController.signal
        });
      }
      const filenameExtForMime = path2.extname(payload.filename || "").toLowerCase();
      const isKnownVideoFile = payload.mediaKind !== "audio" && (ALLOWED_VIDEO_EXTS.has(filenameExtForMime) || (payload.contentType || "").startsWith("video/"));
      const isHtmlResponse = streamResult.contentType.includes("text/html") || streamResult.contentType.includes("application/xhtml+xml");
      const isJsonErrorResponse = payload.mediaKind !== "audio" && streamResult.contentType.includes("application/json");
      const isTextPlainNonVideo = payload.mediaKind !== "audio" && streamResult.contentType.includes("text/plain") && !isKnownVideoFile;
      if (isHtmlResponse || isJsonErrorResponse || isTextPlainNonVideo) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        console.warn(
          `[media/proxy-stream] upstream returned ${streamResult.contentType || "non-video"} (HTTP ${streamResult.upstream.status}) instead of video`
        );
        res.status(502).json({
          error: isHtmlResponse ? "This video link returned a webpage instead of a direct video file." : `External video source returned ${streamResult.contentType} instead of a video file.`
        });
        return;
      }
      if (!streamResult.upstream.ok && streamResult.upstream.status !== 206) {
        const upstreamStatus = streamResult.upstream.status;
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        console.warn(`[media/proxy-stream] upstream rejected stream (HTTP ${upstreamStatus})`);
        res.status(upstreamStatus === 404 ? 404 : 502).json({
          error: `External video returned status ${upstreamStatus}.`
        });
        return;
      }
      const effectiveContentType = streamResult.contentType && streamResult.contentType !== "application/octet-stream" && streamResult.contentType !== "binary/octet-stream" && !streamResult.contentType.includes("text/plain") && !streamResult.contentType.includes("html") ? streamResult.contentType : payload.contentType || "video/mp4";
      const unsupportedBrowserVideoMimes = /* @__PURE__ */ new Set([
        "video/x-matroska",
        "video/mkv",
        "video/x-msvideo",
        "video/avi",
        "video/x-flv",
        "video/x-ms-wmv",
        "video/mp2t",
        "video/x-ms-asf",
        "video/quicktime",
        "video/mpeg",
        "video/3gpp",
        "video/3gpp2",
        "video/divx",
        "video/x-m4v",
        "video/x-dv"
      ]);
      const filenameExt = (payload.sourceExt || path2.extname(payload.filename || "")).toLowerCase();
      const nonNativeVideoExts = /* @__PURE__ */ new Set([
        ".mkv",
        ".avi",
        ".wmv",
        ".flv",
        ".f4v",
        ".ts",
        ".m2ts",
        ".mts",
        ".mpg",
        ".mpeg",
        ".m2p",
        ".m2v",
        ".3gp",
        ".3g2",
        ".vob",
        ".asf",
        ".divx",
        ".mov"
      ]);
      const isSourceMpg = isMpgExtOrMime(
        filenameExt,
        streamResult.contentType || effectiveContentType,
        payload.filename,
        payload.originalUrl
      );
      const shouldTranscodeToMp4 = payload.mediaKind !== "audio" && req.method !== "HEAD" && Boolean(streamResult.upstream.body) && (wantTranscode || isSourceMpg || expectedDisposition === "inline" && (unsupportedBrowserVideoMimes.has(effectiveContentType) || nonNativeVideoExts.has(filenameExt)));
      const outputFilename = shouldTranscodeToMp4 ? replaceVideoExtWithMp4(payload.filename) : payload.filename;
      const resolveFfmpegBin = () => {
        const candidates = [
          (process.env.FFMPEG_PATH || "").trim(),
          "/usr/bin/ffmpeg",
          "/usr/local/bin/ffmpeg",
          "/bin/ffmpeg"
        ].filter(Boolean);
        for (const candidate of candidates) {
          try {
            if (fs2.existsSync(candidate)) return candidate;
          } catch {
          }
        }
        return "ffmpeg";
      };
      const encodedStar = encodeRfc3986(outputFilename);
      const sendDirectPassthrough = async (targetResult) => {
        if (res.headersSent || streamAbortController.signal.aborted) return;
        res.status(targetResult.upstream.status);
        res.setHeader("Content-Type", effectiveContentType || "video/mp4");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader(
          "Content-Disposition",
          `${expectedDisposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
        );
        const passthroughLen = targetResult.upstream.headers.get("content-length");
        if (passthroughLen) res.setHeader("Content-Length", passthroughLen);
        const passthroughRange = targetResult.upstream.headers.get("content-range");
        if (passthroughRange) res.setHeader("Content-Range", passthroughRange);
        res.setHeader(
          "Accept-Ranges",
          targetResult.upstream.headers.get("accept-ranges") || "bytes"
        );
        if (req.method === "HEAD" || !targetResult.upstream.body) {
          await targetResult.upstream.body?.cancel().catch(() => void 0);
          res.end();
          return;
        }
        const passthroughStream = Readable.fromWeb(
          targetResult.upstream.body
        );
        activeNodeStream = passthroughStream;
        passthroughStream.on("error", () => {
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        passthroughStream.pipe(res);
      };
      if (shouldTranscodeToMp4 && streamResult.upstream.body) {
        const ffmpegBin = resolveFfmpegBin();
        let sourceResult = streamResult;
        if (sourceResult.upstream.status === 206) {
          await sourceResult.upstream.body?.cancel().catch(() => void 0);
          sourceResult = await openExternalMediaStream(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35e3,
            signal: streamAbortController.signal
          });
          if (!sourceResult.upstream.ok || !sourceResult.upstream.body) {
            await sourceResult.upstream.body?.cancel().catch(() => void 0);
            res.status(502).json({ error: "Unable to open video source for transcoding." });
            return;
          }
        }
        const nodeStream2 = Readable.fromWeb(
          sourceResult.upstream.body
        );
        activeNodeStream = nodeStream2;
        const ffmpeg = spawn(
          ffmpegBin || "ffmpeg",
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-fflags",
            "+genpts",
            "-err_detect",
            "ignore_err",
            "-analyzeduration",
            "20M",
            "-probesize",
            "20M",
            "-i",
            "pipe:0",
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-ac",
            "2",
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-f",
            "mp4",
            "pipe:1"
          ],
          { stdio: ["pipe", "pipe", "ignore"] }
        );
        activeFfmpeg = ffmpeg;
        let sentHeaders = false;
        let fellBackToDirect = false;
        const sendTranscodeHeaders = () => {
          if (sentHeaders || res.headersSent) return;
          sentHeaders = true;
          res.status(200);
          res.setHeader("Content-Type", "video/mp4");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader(
            "Content-Disposition",
            `${expectedDisposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
          );
        };
        ffmpeg.stdin.on("error", () => {
        });
        nodeStream2.on("error", () => {
          if (!ffmpeg.killed) ffmpeg.kill("SIGKILL");
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        ffmpeg.stdout.once("data", (firstChunk) => {
          if (fellBackToDirect) return;
          sendTranscodeHeaders();
          if (!res.writableEnded) res.write(firstChunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on("error", (err) => {
          console.warn(`[media/proxy-stream] ffmpeg unavailable (${err.message.slice(0, 120)}); falling back to direct stream`);
          nodeStream2.destroy();
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            fellBackToDirect = true;
            void openExternalMediaStream(activeSourceUrl, {
              rangeHeader,
              cookieHeader: activeCookieHeader,
              connectTimeoutMs: 35e3,
              signal: streamAbortController.signal
            }).then((directResult) => sendDirectPassthrough(directResult)).catch(() => {
              if (!res.headersSent) {
                res.status(502).json({
                  error: "This video format is not supported directly by your browser. Try Download instead."
                });
              }
            });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        ffmpeg.on("close", (code) => {
          if (fellBackToDirect) return;
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            console.warn(`[media/proxy-stream] ffmpeg exited before output (code ${code ?? "null"})`);
            res.status(502).json({ error: "Unable to convert this video for browser playback." });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        nodeStream2.pipe(ffmpeg.stdin);
        return;
      }
      res.status(streamResult.upstream.status);
      res.setHeader("Content-Type", effectiveContentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        `${expectedDisposition}; filename="${payload.filename}"; filename*=UTF-8''${encodedStar}`
      );
      const contentLen = streamResult.upstream.headers.get("content-length");
      if (contentLen) res.setHeader("Content-Length", contentLen);
      const contentRange = streamResult.upstream.headers.get("content-range");
      if (contentRange) res.setHeader("Content-Range", contentRange);
      res.setHeader("Accept-Ranges", streamResult.upstream.headers.get("accept-ranges") || "bytes");
      if (req.method === "HEAD" || !streamResult.upstream.body) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(
        streamResult.upstream.body
      );
      activeNodeStream = nodeStream;
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !streamAbortController.signal.aborted) {
        const message = err instanceof Error ? err.message : expectedDisposition === "inline" ? "Video stream failed." : "Download stream failed.";
        console.warn(`[media/proxy-${expectedDisposition === "inline" ? "stream" : "download"}] error: ${message.slice(0, 180)}`);
        res.status(502).json({ error: message });
      }
    }
  }
  app.get("/api/media/proxy-download", (req, res) => {
    void handleProxiedMediaRequest(req, res, "attachment");
  });
  app.get("/api/media/proxy-stream", (req, res) => {
    void handleProxiedMediaRequest(req, res, "inline");
  });
  function resolveServerFfmpegBin() {
    const candidates = [
      (process.env.FFMPEG_PATH || "").trim(),
      "/usr/bin/ffmpeg",
      "/usr/local/bin/ffmpeg",
      "/bin/ffmpeg"
    ].filter(Boolean);
    for (const candidate of candidates) {
      try {
        if (fs2.existsSync(candidate)) return candidate;
      } catch {
      }
    }
    return "ffmpeg";
  }
  function extractValidatedDriveTarget(req) {
    const rawParam = typeof req.params.fileIdWithExt === "string" ? req.params.fileIdWithExt.trim() : "";
    const rawIdQuery = typeof req.query.id === "string" ? req.query.id.trim() : "";
    const rawUrlQuery = typeof req.query.url === "string" ? req.query.url.trim() : "";
    const rawRkQuery = typeof req.query.resourcekey === "string" ? req.query.resourcekey.trim() : "";
    let fileId = "";
    let resourceKey = /^[a-zA-Z0-9_-]{4,120}$/.test(rawRkQuery) ? rawRkQuery : "";
    if (rawParam) {
      fileId = rawParam.replace(/\.mp4$/i, "");
    } else if (rawIdQuery) {
      fileId = rawIdQuery.replace(/\.mp4$/i, "");
    } else if (rawUrlQuery) {
      const extracted = extractGoogleDriveFileId(rawUrlQuery);
      if (extracted) {
        fileId = extracted;
        try {
          const parsedRk = new URL(rawUrlQuery).searchParams.get("resourcekey") || "";
          if (!resourceKey && /^[a-zA-Z0-9_-]{4,120}$/.test(parsedRk)) {
            resourceKey = parsedRk;
          }
        } catch {
        }
      }
    }
    if (!fileId || !/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return null;
    }
    const driveUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view${resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ""}`;
    return { fileId, resourceKey, driveUrl };
  }
  app.post(
    "/api/media/convert-drive-link",
    express.json({ limit: "16kb" }),
    securityShield.bodyInspectionMiddleware,
    async (req, res) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: "Please log in to convert a Google Drive video link." });
          return;
        }
        if (authResult.user.signInProvider === "anonymous") {
          res.status(403).json({ error: "Please log in with Google or email to convert links." });
          return;
        }
        const body = req.body || {};
        const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: "Paste a valid Google Drive video link." });
          return;
        }
        if (isGoogleDriveFolderUrl(rawUrl)) {
          res.status(400).json({ error: "That is a Google Drive folder link. Paste a direct video file link." });
          return;
        }
        const fileId = extractGoogleDriveFileId(rawUrl);
        if (!fileId) {
          res.status(400).json({ error: "Only Google Drive file links can be converted with this tool." });
          return;
        }
        let resourceKey = "";
        try {
          const parsedRk = new URL(rawUrl).searchParams.get("resourcekey") || "";
          if (/^[a-zA-Z0-9_-]{4,120}$/.test(parsedRk)) {
            resourceKey = parsedRk;
          }
        } catch {
          resourceKey = "";
        }
        const canonicalDriveUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view${resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ""}`;
        const resolved = await resolveExternalDownloadTarget(canonicalDriveUrl, "video", {
          bypassCache: false
        });
        const mp4Path = `/api/media/drive-mp4/${encodeURIComponent(fileId)}.mp4${resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ""}`;
        const requestBase = resolvePublicOrigin(req);
        const mp4Url = requestBase ? `${requestBase}${mp4Path}` : mp4Path;
        const nonNativeVideoExts = /* @__PURE__ */ new Set([
          ".mkv",
          ".avi",
          ".wmv",
          ".flv",
          ".f4v",
          ".ts",
          ".m2ts",
          ".mts",
          ".mpg",
          ".mpeg",
          ".m2p",
          ".m2v",
          ".3gp",
          ".3g2",
          ".vob",
          ".asf",
          ".divx",
          ".mov"
        ]);
        const isMpg = Boolean(resolved.isMpg);
        const willTranscodeToMp4 = isMpg || nonNativeVideoExts.has((resolved.ext || "").toLowerCase());
        res.json({
          fileId,
          mp4Path,
          mp4Url,
          originalFilename: resolved.originalFilename || `drive-video${resolved.ext || ".mp4"}`,
          detectedExt: resolved.ext || ".mp4",
          detectedContentType: resolved.contentType || "video/mp4",
          isMpg,
          willTranscodeToMp4
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to convert Google Drive link.";
        const status = message.includes("private") || message.includes("quota") ? 502 : message.includes("folder") || message.includes("Invalid") ? 400 : 502;
        res.status(status).json({ error: message });
      }
    }
  );
  async function handleGoogleDriveMp4Request(req, res) {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site media streaming is blocked." });
      return;
    }
    const target = extractValidatedDriveTarget(req);
    if (!target) {
      res.status(400).json({ error: "Invalid Google Drive video link or file ID." });
      return;
    }
    const streamAbortController = new AbortController();
    let activeNodeStream = null;
    let activeFfmpeg = null;
    res.on("close", () => {
      if (!res.writableEnded) {
        streamAbortController.abort();
        activeNodeStream?.destroy();
        if (activeFfmpeg && !activeFfmpeg.killed) {
          activeFfmpeg.kill("SIGKILL");
        }
      }
    });
    const isDownload = req.query.download === "1";
    const disposition = isDownload ? "attachment" : "inline";
    const requestedName = typeof req.query.name === "string" ? req.query.name.trim() : "";
    try {
      const resolved = await resolveExternalDownloadTarget(target.driveUrl, "video");
      const outputFilename = sanitizeDownloadFilename(
        requestedName ? replaceVideoExtWithMp4(requestedName) : replaceVideoExtWithMp4(resolved.originalFilename || `wanluomovies-${target.fileId}.mp4`),
        `wanluomovies-${target.fileId}.mp4`,
        ".mp4"
      );
      const encodedStar = encodeRfc3986(outputFilename);
      if (req.method === "HEAD") {
        res.status(200);
        res.setHeader("Content-Type", "video/mp4");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader(
          "Content-Disposition",
          `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
        );
        res.end();
        return;
      }
      const nonNativeVideoExts = /* @__PURE__ */ new Set([
        ".mkv",
        ".avi",
        ".wmv",
        ".flv",
        ".f4v",
        ".ts",
        ".m2ts",
        ".mts",
        ".mpg",
        ".mpeg",
        ".m2p",
        ".m2v",
        ".3gp",
        ".3g2",
        ".vob",
        ".asf",
        ".divx",
        ".mov"
      ]);
      const forceTranscode = req.query.transcode === "1" || Boolean(resolved.isMpg) || nonNativeVideoExts.has((resolved.ext || "").toLowerCase());
      const rangeHeader = !forceTranscode && typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range) ? req.headers.range : void 0;
      let activeSourceUrl = resolved.resolvedUrl;
      let activeCookieHeader = resolved.cookieHeader;
      let streamResult = await openExternalMediaStream(activeSourceUrl, {
        rangeHeader,
        cookieHeader: activeCookieHeader,
        connectTimeoutMs: 35e3,
        signal: streamAbortController.signal
      });
      const needsRefresh = streamResult.contentType.includes("text/html") || streamResult.contentType.includes("application/xhtml+xml") || streamResult.upstream.status === 400 || streamResult.upstream.status === 401 || streamResult.upstream.status === 403 || streamResult.upstream.status === 410;
      if (needsRefresh) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        const refreshed = await resolveExternalDownloadTarget(target.driveUrl, "video", {
          bypassCache: true
        });
        activeSourceUrl = refreshed.resolvedUrl;
        activeCookieHeader = refreshed.cookieHeader;
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          rangeHeader,
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35e3,
          signal: streamAbortController.signal
        });
      }
      if (streamResult.contentType.includes("text/html") || streamResult.contentType.includes("application/xhtml+xml")) {
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        res.status(502).json({
          error: 'This Google Drive link returned a webpage instead of a video. Make sure it is shared with "Anyone with the link".'
        });
        return;
      }
      if (!streamResult.upstream.ok && streamResult.upstream.status !== 206) {
        const status = streamResult.upstream.status;
        await streamResult.upstream.body?.cancel().catch(() => void 0);
        res.status(status === 404 ? 404 : 502).json({
          error: `Google Drive returned status ${status}.`
        });
        return;
      }
      if (!streamResult.upstream.body) {
        res.status(502).json({ error: "Google Drive returned an empty video stream." });
        return;
      }
      const startFfmpegTranscode = (sourceNodeStream) => {
        const ffmpegBin = resolveServerFfmpegBin();
        const ffmpeg = spawn(
          ffmpegBin,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-fflags",
            "+genpts",
            "-err_detect",
            "ignore_err",
            "-analyzeduration",
            "20M",
            "-probesize",
            "20M",
            "-i",
            "pipe:0",
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-ac",
            "2",
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-f",
            "mp4",
            "pipe:1"
          ],
          { stdio: ["pipe", "pipe", "ignore"] }
        );
        activeFfmpeg = ffmpeg;
        activeNodeStream = sourceNodeStream;
        let sentHeaders = false;
        const sendHeaders = () => {
          if (sentHeaders || res.headersSent) return;
          sentHeaders = true;
          res.status(200);
          res.setHeader("Content-Type", "video/mp4");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader(
            "Content-Disposition",
            `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
          );
        };
        ffmpeg.stdin.on("error", () => void 0);
        sourceNodeStream.on("error", () => {
          if (!ffmpeg.killed) ffmpeg.kill("SIGKILL");
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        ffmpeg.stdout.once("data", (firstChunk) => {
          sendHeaders();
          if (!res.writableEnded) res.write(firstChunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on("error", () => {
          sourceNodeStream.destroy();
          if (!res.headersSent) {
            res.status(502).json({ error: "Video conversion tool (ffmpeg) is unavailable." });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        ffmpeg.on("close", () => {
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            res.status(502).json({ error: "Unable to convert this Google Drive video to MP4." });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        sourceNodeStream.pipe(ffmpeg.stdin);
      };
      if (forceTranscode) {
        if (streamResult.upstream.status === 206) {
          await streamResult.upstream.body.cancel().catch(() => void 0);
          streamResult = await openExternalMediaStream(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35e3,
            signal: streamAbortController.signal
          });
          if (!streamResult.upstream.ok || !streamResult.upstream.body) {
            await streamResult.upstream.body?.cancel().catch(() => void 0);
            res.status(502).json({ error: "Unable to open Google Drive video for MP4 conversion." });
            return;
          }
        }
        const nodeStream2 = Readable.fromWeb(
          streamResult.upstream.body
        );
        startFfmpegTranscode(nodeStream2);
        return;
      }
      res.status(streamResult.upstream.status);
      res.setHeader(
        "Content-Type",
        streamResult.contentType && streamResult.contentType.startsWith("video/") ? streamResult.contentType : "video/mp4"
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
      );
      const len = streamResult.upstream.headers.get("content-length");
      if (len) res.setHeader("Content-Length", len);
      const range = streamResult.upstream.headers.get("content-range");
      if (range) res.setHeader("Content-Range", range);
      res.setHeader("Accept-Ranges", streamResult.upstream.headers.get("accept-ranges") || "bytes");
      const nodeStream = Readable.fromWeb(
        streamResult.upstream.body
      );
      activeNodeStream = nodeStream;
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !streamAbortController.signal.aborted) {
        const message = err instanceof Error ? err.message : "Unable to play Google Drive MP4 stream.";
        res.status(502).json({ error: message });
      }
    }
  }
  app.get("/api/media/drive-mp4/:fileIdWithExt", (req, res) => {
    void handleGoogleDriveMp4Request(req, res);
  });
  app.get("/api/media/drive-mp4", (req, res) => {
    void handleGoogleDriveMp4Request(req, res);
  });
  function parseChunkUploadHeaders(req, maxBytes, mediaKind, isR2Proxy = false) {
    const rawUploadId = String(req.headers["x-upload-id"] || "").trim();
    if (!rawUploadId) {
      return { chunkMeta: null };
    }
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(rawUploadId)) {
      return { chunkMeta: null, error: { status: 400, message: "Invalid chunk upload session ID." } };
    }
    const chunkIndex = Number(req.headers["x-chunk-index"]);
    const totalChunks = Number(req.headers["x-total-chunks"]);
    const totalSize = Number(req.headers["x-total-size"]);
    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 1e3 || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= totalChunks || !Number.isInteger(totalSize) || totalSize < 1) {
      return { chunkMeta: null, error: { status: 400, message: "Invalid chunk upload metadata." } };
    }
    if (totalSize > maxBytes) {
      return {
        chunkMeta: null,
        error: {
          status: 413,
          message: mediaKind === "video" ? isR2Proxy ? "Video exceeds the 250 MB proxy upload limit. Enable CORS on your R2 bucket for direct multi-gigabyte uploads." : "Video exceeds the 500 MB server upload limit." : mediaKind === "audio" ? "Audio file exceeds the 100 MB upload limit." : "Image exceeds the 15 MB upload limit."
        }
      };
    }
    return {
      chunkMeta: {
        uploadId: rawUploadId,
        chunkIndex,
        totalChunks,
        totalSize
      }
    };
  }
  function cleanupExpiredChunkDirs(rootDir) {
    const cutoff = Date.now() - 2 * 60 * 60 * 1e3;
    void fs2.promises.readdir(rootDir, { withFileTypes: true }).then(async (entries) => {
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const full = path2.resolve(rootDir, entry.name);
        if (!full.startsWith(rootDir + path2.sep)) continue;
        const st = await fs2.promises.stat(full).catch(() => null);
        if (st && st.mtimeMs < cutoff) {
          await fs2.promises.rm(full, { recursive: true, force: true }).catch(() => void 0);
        }
      }
    }).catch(() => void 0);
  }
  function resolveScopedChunkDir(rootDir, uid, scope, uploadId) {
    const scopeHash = crypto2.createHash("sha256").update(`${uid}:${scope}:${uploadId}`).digest("hex").slice(0, 32);
    const dir = path2.resolve(rootDir, scopeHash);
    if (!dir.startsWith(rootDir + path2.sep)) return null;
    fs2.mkdirSync(dir, { recursive: true });
    return dir;
  }
  function streamRequestToFile(req, destPath, maxBytes) {
    return new Promise((resolve, reject) => {
      const writeStream = fs2.createWriteStream(destPath);
      let totalBytes = 0;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        writeStream.destroy();
        fs2.unlink(destPath, () => void 0);
        reject(err);
      };
      req.on("data", (chunk) => {
        if (settled) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          req.destroy();
          const err = new Error("Chunk exceeds upload limit.");
          err.status = 413;
          fail(err);
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
        }
      });
      writeStream.on("drain", () => {
        if (!settled) req.resume();
      });
      req.on("aborted", () => {
        const err = new Error("Upload request was aborted.");
        err.status = 499;
        fail(err);
      });
      req.on("error", (reqErr) => {
        const err = new Error(reqErr?.message || "Upload stream error.");
        err.status = 400;
        fail(err);
      });
      req.on("end", () => {
        if (!settled) writeStream.end();
      });
      writeStream.on("finish", () => {
        if (settled) return;
        settled = true;
        resolve({ bytes: totalBytes });
      });
      writeStream.on("error", () => {
        const err = new Error("Failed to write upload chunk.");
        err.status = 500;
        fail(err);
      });
      req.resume();
    });
  }
  async function concatenateChunkPartsToFile(stageDir, totalChunks, expectedTotalSize, destPath) {
    let totalWritten = 0;
    const partPaths = [];
    for (let i = 0; i < totalChunks; i += 1) {
      const partPath = path2.resolve(stageDir, `part-${i}.bin`);
      if (!partPath.startsWith(stageDir + path2.sep) || !fs2.existsSync(partPath)) {
        throw new Error("Missing upload chunk; please retry the upload.");
      }
      const stat = await fs2.promises.stat(partPath);
      totalWritten += stat.size;
      partPaths.push(partPath);
    }
    if (totalWritten !== expectedTotalSize || totalWritten <= 0) {
      throw new Error("Uploaded chunks do not match expected file size; please retry.");
    }
    const outStream = fs2.createWriteStream(destPath);
    try {
      for (const partPath of partPaths) {
        await new Promise((resolve, reject) => {
          const inStream = fs2.createReadStream(partPath);
          inStream.on("error", reject);
          outStream.on("error", reject);
          inStream.on("data", (chunk) => {
            if (!outStream.write(chunk)) {
              inStream.pause();
              outStream.once("drain", () => inStream.resume());
            }
          });
          inStream.on("end", () => resolve());
        });
      }
      await new Promise((resolve, reject) => {
        outStream.on("error", reject);
        outStream.end(() => resolve());
      });
      return totalWritten;
    } catch (err) {
      outStream.destroy();
      fs2.unlink(destPath, () => void 0);
      throw err;
    }
  }
  async function readChunkPartsBuffer(stageDir, totalChunks, expectedTotalSize) {
    const buffers = [];
    let totalSize = 0;
    for (let i = 0; i < totalChunks; i += 1) {
      const partPath = path2.resolve(stageDir, `part-${i}.bin`);
      if (!partPath.startsWith(stageDir + path2.sep) || !fs2.existsSync(partPath)) {
        throw new Error("Missing upload chunk; please retry the upload.");
      }
      const partBuf = await fs2.promises.readFile(partPath);
      totalSize += partBuf.length;
      buffers.push(partBuf);
    }
    if (totalSize !== expectedTotalSize || totalSize <= 0) {
      throw new Error("Uploaded chunks do not match expected file size; please retry.");
    }
    return Buffer.concat(buffers);
  }
  async function handleLocalServerUpload(req, res, options) {
    try {
      req.pause();
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to upload media." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: "Admin access is required to upload files." });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: "An active music upload pass is required to upload songs." });
          return;
        }
      }
      const mediaKind = String(req.headers["x-media-kind"] || (options.allowMusicUser ? "audio" : "video")).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== "audio" && mediaKind !== "image") {
          res.status(400).json({ error: "Music uploads only support audio files and artwork images." });
          return;
        }
      } else if (mediaKind !== "video" && mediaKind !== "image" && mediaKind !== "audio") {
        res.status(400).json({ error: "Media kind must be video, audio, or image." });
        return;
      }
      const rawHeaderFilename = String(req.headers["x-file-name"] || "upload").trim();
      let rawFilename = rawHeaderFilename;
      if (req.headers["x-file-name-encoded"] === "1") {
        try {
          rawFilename = decodeURIComponent(rawHeaderFilename);
        } catch {
          rawFilename = rawHeaderFilename;
        }
      }
      let ext = resolveUploadExtension(rawFilename, req.headers["content-type"], mediaKind);
      const rawContentType = String(req.headers["content-type"] || "").toLowerCase().split(";")[0].trim();
      if (mediaKind === "image" && (!ext || !ALLOWED_IMAGE_EXTS.has(ext))) {
        if (rawContentType.startsWith("image/") || rawContentType === "application/octet-stream" || !rawContentType) {
          ext = ext && /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : ".img";
        }
      }
      const allowedExts = mediaKind === "video" ? ALLOWED_VIDEO_EXTS : mediaKind === "audio" ? ALLOWED_AUDIO_EXTS : ALLOWED_IMAGE_EXTS;
      const maxBytes = mediaKind === "video" ? MAX_VIDEO_BYTES : mediaKind === "audio" ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
      if (mediaKind !== "image" && !allowedExts.has(ext)) {
        res.status(400).json({
          error: mediaKind === "video" ? "Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG." : "Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC."
        });
        return;
      }
      if (mediaKind === "image" && !ext) {
        ext = ".img";
      }
      const { chunkMeta, error: chunkHeaderError } = parseChunkUploadHeaders(req, maxBytes, mediaKind, false);
      if (chunkHeaderError) {
        res.status(chunkHeaderError.status).json({ error: chunkHeaderError.message });
        return;
      }
      const fileToken = `${mediaKind}-${Date.now()}-${crypto2.randomBytes(6).toString("hex")}`;
      const uniqueName = `${fileToken}${ext}`;
      const tempPath = path2.resolve(UPLOADS_DIR, `.tmp-${uniqueName}`);
      const finalPath = path2.resolve(UPLOADS_DIR, uniqueName);
      if (!tempPath.startsWith(UPLOADS_DIR + path2.sep) || !finalPath.startsWith(UPLOADS_DIR + path2.sep)) {
        res.status(400).json({ error: "Invalid upload path." });
        return;
      }
      const finalizeUploadedTempFile = async (writtenBytes) => {
        if (mediaKind === "image") {
          const normalized = await normalizeUploadedImageFileOnServer(tempPath, ext);
          const outName = `${fileToken}${normalized.ext}`;
          const outPath = path2.resolve(UPLOADS_DIR, outName);
          if (!outPath.startsWith(UPLOADS_DIR + path2.sep)) {
            await fs2.promises.unlink(normalized.path).catch(() => void 0);
            throw new Error("Invalid finalized upload path.");
          }
          await fs2.promises.rename(normalized.path, outPath);
          return {
            url: `/uploads/${outName}`,
            filename: outName,
            size: normalized.size
          };
        }
        if (mediaKind === "video") {
          const mpgExts = /* @__PURE__ */ new Set([".mpg", ".mpeg", ".m2p", ".m2v", ".vob"]);
          let shouldConvertUpload = mpgExts.has(ext.toLowerCase());
          if (!shouldConvertUpload) {
            try {
              const fh = await fs2.promises.open(tempPath, "r");
              try {
                const headBuf = Buffer.alloc(512);
                const { bytesRead } = await fh.read(headBuf, 0, 512, 0);
                shouldConvertUpload = isMpegMagicBytes(headBuf.subarray(0, bytesRead));
              } finally {
                await fh.close();
              }
            } catch {
            }
          }
          if (shouldConvertUpload) {
            const mp4Name = `${fileToken}.mp4`;
            const mp4Path = path2.resolve(UPLOADS_DIR, mp4Name);
            if (!mp4Path.startsWith(UPLOADS_DIR + path2.sep)) {
              await fs2.promises.unlink(tempPath).catch(() => void 0);
              throw new Error("Invalid finalized upload path.");
            }
            const ffmpegBin = resolveServerFfmpegBin();
            await execFileAsync(
              ffmpegBin,
              [
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-fflags",
                "+genpts",
                "-err_detect",
                "ignore_err",
                "-i",
                tempPath,
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
                "-vf",
                "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-ac",
                "2",
                "-movflags",
                "+faststart",
                mp4Path
              ],
              { timeout: 10 * 60 * 1e3 }
            );
            await fs2.promises.unlink(tempPath).catch(() => void 0);
            const stat = await fs2.promises.stat(mp4Path);
            return {
              url: `/uploads/${mp4Name}`,
              filename: mp4Name,
              size: stat.size,
              convertedToMp4: true
            };
          }
        }
        await fs2.promises.rename(tempPath, finalPath);
        return {
          url: `/uploads/${uniqueName}`,
          filename: uniqueName,
          size: writtenBytes
        };
      };
      if (chunkMeta) {
        if (chunkMeta.chunkIndex === 0) cleanupExpiredChunkDirs(CHUNK_STAGING_ROOT);
        const stageDir = resolveScopedChunkDir(
          CHUNK_STAGING_ROOT,
          authResult.user.uid,
          options.allowMusicUser ? "music" : "admin",
          chunkMeta.uploadId
        );
        if (!stageDir) {
          res.status(400).json({ error: "Invalid chunk staging path." });
          return;
        }
        const chunkTmp = path2.resolve(
          stageDir,
          `.tmp-${chunkMeta.chunkIndex}-${crypto2.randomBytes(4).toString("hex")}`
        );
        const partPath = path2.resolve(stageDir, `part-${chunkMeta.chunkIndex}.bin`);
        const { bytes: chunkBytes } = await streamRequestToFile(req, chunkTmp, MAX_SINGLE_CHUNK_BYTES);
        if (chunkBytes <= 0) {
          fs2.unlink(chunkTmp, () => void 0);
          res.status(400).json({ error: "Uploaded chunk was empty." });
          return;
        }
        await fs2.promises.rename(chunkTmp, partPath);
        if (chunkMeta.chunkIndex < chunkMeta.totalChunks - 1) {
          res.json({
            chunked: true,
            partial: true,
            chunkIndex: chunkMeta.chunkIndex,
            receivedBytes: chunkBytes
          });
          return;
        }
        try {
          const assembledSize = await concatenateChunkPartsToFile(
            stageDir,
            chunkMeta.totalChunks,
            chunkMeta.totalSize,
            tempPath
          );
          await fs2.promises.rm(stageDir, { recursive: true, force: true }).catch(() => void 0);
          const result = await finalizeUploadedTempFile(assembledSize);
          res.json(result);
          return;
        } catch (assembleErr) {
          await fs2.promises.rm(stageDir, { recursive: true, force: true }).catch(() => void 0);
          fs2.unlink(tempPath, () => void 0);
          const message = assembleErr instanceof Error ? assembleErr.message : "Failed to assemble uploaded chunks.";
          res.status(400).json({ error: message });
          return;
        }
      }
      const writeStream = fs2.createWriteStream(tempPath);
      let totalBytes = 0;
      let aborted = false;
      const cleanupTemp = () => {
        fs2.unlink(tempPath, () => void 0);
      };
      req.on("data", (chunk) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          writeStream.destroy();
          cleanupTemp();
          req.destroy();
          if (!res.headersSent) {
            res.status(413).json({
              error: mediaKind === "video" ? "Video exceeds the 500 MB server upload limit." : mediaKind === "audio" ? "Audio file exceeds the 100 MB upload limit." : "Image exceeds the 15 MB upload limit."
            });
          }
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
        }
      });
      writeStream.on("drain", () => {
        if (!aborted) req.resume();
      });
      req.on("aborted", () => {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
      });
      req.on("error", () => {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
      });
      req.on("end", () => {
        if (aborted) return;
        writeStream.end();
      });
      req.resume();
      writeStream.on("finish", () => {
        if (aborted) return;
        if (totalBytes === 0) {
          cleanupTemp();
          if (!res.headersSent) {
            res.status(400).json({ error: "Uploaded file was empty." });
          }
          return;
        }
        void finalizeUploadedTempFile(totalBytes).then((result) => {
          if (!res.headersSent) {
            res.json(result);
          }
        }).catch((finalizeErr) => {
          cleanupTemp();
          if (!res.headersSent) {
            const message = finalizeErr instanceof Error ? finalizeErr.message : "Failed to finalize uploaded file.";
            res.status(400).json({ error: message });
          }
        });
      });
      writeStream.on("error", () => {
        aborted = true;
        cleanupTemp();
        if (!res.headersSent) {
          res.status(500).json({ error: "Failed to store uploaded file." });
        }
      });
    } catch (err) {
      if (!res.headersSent) {
        const status = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" ? err.status : 500;
        const message = err instanceof Error ? err.message : "Upload failed.";
        res.status(status === 499 ? 400 : status).json({ error: message });
      }
    }
  }
  app.post("/api/admin/upload", async (req, res) => {
    await handleLocalServerUpload(req, res, { allowMusicUser: false });
  });
  app.post("/api/music/upload", async (req, res) => {
    await handleLocalServerUpload(req, res, { allowMusicUser: true });
  });
  app.get("/api/admin/storage", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to inspect storage." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to browse storage." });
        return;
      }
      const entries = await fs2.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
      const files = [];
      for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith(".")) continue;
        const ext = path2.extname(entry.name).toLowerCase();
        const isAudio = entry.name.startsWith("audio-") || ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_VIDEO_EXTS.has(ext);
        const isVideo = !isAudio && ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isAudio && !isImage) continue;
        const fullPath = path2.resolve(UPLOADS_DIR, entry.name);
        if (!fullPath.startsWith(UPLOADS_DIR + path2.sep)) continue;
        const stat = await fs2.promises.stat(fullPath);
        const kind = isAudio ? "audio" : isVideo ? "video" : "image";
        files.push({
          id: `server-${entry.name.replace(/[^a-zA-Z0-9_-]+/g, "-")}`,
          name: entry.name,
          path: `/uploads/${entry.name}`,
          url: `/uploads/${entry.name}`,
          kind,
          contentType: inferContentTypeFromExt(ext, kind),
          sizeBytes: stat.size,
          provider: "server",
          createdAtMs: stat.mtimeMs
        });
      }
      files.sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({ files });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to list server uploads.";
      res.status(500).json({ error: message });
    }
  });
  app.delete("/api/admin/storage/:filename", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to delete media." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to delete files." });
        return;
      }
      const rawName = String(req.params.filename || "").trim();
      if (!rawName || rawName.startsWith(".") || !/^[a-zA-Z0-9._-]+$/.test(rawName)) {
        res.status(400).json({ error: "Invalid media filename." });
        return;
      }
      const resolved = path2.resolve(UPLOADS_DIR, rawName);
      if (!resolved.startsWith(UPLOADS_DIR + path2.sep)) {
        res.status(400).json({ error: "Invalid storage path." });
        return;
      }
      if (!fs2.existsSync(resolved)) {
        res.status(404).json({ error: "File not found in server storage." });
        return;
      }
      await fs2.promises.unlink(resolved);
      res.json({ deleted: true, filename: rawName });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete server file.";
      res.status(500).json({ error: message });
    }
  });
  app.get("/api/media/r2/*", async (req, res) => {
    const rawKeyCandidate = String(req.params[0] || "");
    const extCandidate = path2.extname(rawKeyCandidate).toLowerCase();
    const isMediaStreamOrAudio = Boolean(extCandidate) && (ALLOWED_VIDEO_EXTS.has(extCandidate) || ALLOWED_AUDIO_EXTS.has(extCandidate));
    if (isMediaStreamOrAudio && isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: "Cross-site media streaming is blocked." });
      return;
    }
    const r2AbortController = new AbortController();
    let activeNodeStream = null;
    res.on("close", () => {
      if (!res.writableEnded) {
        r2AbortController.abort();
        activeNodeStream?.destroy();
      }
    });
    try {
      const config = getR2Config();
      if (!config) {
        res.status(503).json({ error: "Cloudflare R2 storage is not configured." });
        return;
      }
      const rawKey = decodeURIComponent(rawKeyCandidate);
      const objectKey = validateR2ObjectKey(rawKey);
      if (!objectKey) {
        res.status(400).json({ error: "Invalid R2 object key." });
        return;
      }
      const extraHeaders = {};
      if (typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range)) {
        extraHeaders.range = req.headers.range;
      }
      const signed = buildR2SignedHeaders({
        config,
        method: "GET",
        objectKey,
        extraHeaders
      });
      const connectTimer = setTimeout(() => r2AbortController.abort(), 25e3);
      let upstream;
      try {
        upstream = await fetch(signed.url, {
          headers: signed.headers,
          signal: r2AbortController.signal
        });
      } finally {
        clearTimeout(connectTimer);
      }
      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => void 0);
        res.status(upstream.status === 404 ? 404 : 502).json({
          error: upstream.status === 404 ? "Media object not found in R2." : "Failed to stream R2 object."
        });
        return;
      }
      res.status(upstream.status);
      const ext = path2.extname(objectKey).toLowerCase();
      res.setHeader(
        "Content-Type",
        normalizeMediaContentType(upstream.headers.get("content-type"), ext)
      );
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("X-Content-Type-Options", "nosniff");
      const contentLen = upstream.headers.get("content-length");
      if (contentLen) res.setHeader("Content-Length", contentLen);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) res.setHeader("Content-Range", contentRange);
      res.setHeader("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
      res.setHeader("Cache-Control", "public, max-age=604800");
      if (req.query.download === "1") {
        const fallbackName = path2.basename(objectKey);
        const downloadName = sanitizeDownloadFilename(String(req.query.name || ""), fallbackName, ext);
        const encodedStar = encodeRfc3986(downloadName);
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${downloadName}"; filename*=UTF-8''${encodedStar}`
        );
      }
      if (req.method === "HEAD" || !upstream.body) {
        await upstream.body?.cancel().catch(() => void 0);
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upstream.body);
      activeNodeStream = nodeStream;
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !r2AbortController.signal.aborted) {
        const message = err instanceof Error ? err.message : "R2 stream failed.";
        res.status(500).json({ error: message });
      }
    }
  });
  app.get("/api/media/poster-proxy", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).json({ error: "Missing or invalid poster URL." });
      return;
    }
    try {
      if (isGoogleDriveFolderUrl(rawUrl)) {
        res.status(400).json({
          error: 'This is a Google Drive folder link. Open the poster image file itself, set sharing to "Anyone with the link", and copy the file link.'
        });
        return;
      }
      const driveFileId = extractGoogleDriveFileId(rawUrl);
      if (driveFileId) {
        const driveImage = await fetchGoogleDriveImage(driveFileId, 5500);
        res.setHeader("Content-Type", driveImage.detectedMime);
        res.setHeader("Content-Length", String(driveImage.buffer.length));
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.send(driveImage.buffer);
        return;
      }
      const fetched = await fetchExternalSafe(rawUrl, {
        accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        maxBytes: MAX_IMAGE_BYTES,
        timeoutMs: 9e3
      });
      if (!fetched.ok) {
        res.status(fetched.status === 404 ? 404 : 502).json({
          error: `External poster returned status ${fetched.status}.`
        });
        return;
      }
      const detectedMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (!detectedMime) {
        res.status(415).json({ error: "URL did not return a supported image format." });
        return;
      }
      res.setHeader("Content-Type", detectedMime);
      res.setHeader("Content-Length", String(fetched.buffer.length));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(fetched.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to fetch external poster.";
      const status = message.includes("not allowed") || message.includes("Invalid") || message.includes("resolve") ? 400 : 502;
      res.status(status).json({ error: message });
    }
  });
  async function handleR2RawUpload(req, res, options) {
    try {
      req.pause();
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to upload media to R2." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: "Admin access is required to upload files to R2." });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: "An active music upload pass is required to upload songs." });
          return;
        }
      }
      const config = getR2Config();
      if (!config) {
        res.status(503).json({
          error: "Cloudflare R2 is not configured. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in Settings -> Secrets."
        });
        return;
      }
      const mediaKind = String(req.headers["x-media-kind"] || (options.allowMusicUser ? "audio" : "video")).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== "audio" && mediaKind !== "image") {
          res.status(400).json({ error: "Music uploads only support audio files and artwork images." });
          return;
        }
      } else if (mediaKind !== "video" && mediaKind !== "image" && mediaKind !== "audio") {
        res.status(400).json({ error: "Media kind must be video, audio, or image." });
        return;
      }
      const rawHeaderFilename = String(req.headers["x-file-name"] || "upload").trim();
      let rawFilename = rawHeaderFilename;
      if (req.headers["x-file-name-encoded"] === "1") {
        try {
          rawFilename = decodeURIComponent(rawHeaderFilename);
        } catch {
          rawFilename = rawHeaderFilename;
        }
      }
      let ext = resolveUploadExtension(rawFilename, req.headers["content-type"], mediaKind);
      const rawR2ContentType = String(req.headers["content-type"] || "").toLowerCase().split(";")[0].trim();
      if (mediaKind === "image" && (!ext || !ALLOWED_IMAGE_EXTS.has(ext))) {
        if (rawR2ContentType.startsWith("image/") || rawR2ContentType === "application/octet-stream" || !rawR2ContentType) {
          ext = ext && /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : ".img";
        }
      }
      const allowedExts = mediaKind === "video" ? ALLOWED_VIDEO_EXTS : mediaKind === "audio" ? ALLOWED_AUDIO_EXTS : ALLOWED_IMAGE_EXTS;
      const maxBytes = mediaKind === "video" ? MAX_R2_PROXY_VIDEO_BYTES : mediaKind === "audio" ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
      if (mediaKind !== "image" && !allowedExts.has(ext)) {
        res.status(400).json({
          error: mediaKind === "video" ? "Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG." : "Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC."
        });
        return;
      }
      if (mediaKind === "image" && !ext) {
        ext = ".img";
      }
      const { chunkMeta, error: chunkHeaderError } = parseChunkUploadHeaders(req, maxBytes, mediaKind, true);
      if (chunkHeaderError) {
        res.status(chunkHeaderError.status).json({ error: chunkHeaderError.message });
        return;
      }
      const requestedKey = String(req.headers["x-r2-key"] || "").trim();
      const folder = mediaKind === "video" ? "media/videos" : mediaKind === "audio" ? "media/audio" : "media/posters";
      const baseSlug = path2.basename(rawFilename, ext).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || mediaKind;
      const generatedKey = `${folder}/${Date.now()}-${crypto2.randomBytes(4).toString("hex")}-${baseSlug}${ext}`;
      const objectKey = requestedKey ? validateR2ObjectKey(requestedKey) : generatedKey;
      if (!objectKey) {
        res.status(400).json({ error: "Invalid R2 object key." });
        return;
      }
      const uploadNormalizedBufferToR2 = async (rawBuf, rawContentTypeHeader) => {
        const typedKind = mediaKind;
        let finalBuf = rawBuf;
        let finalExt = ext;
        let contentType = normalizeMediaContentType(rawContentTypeHeader, ext, typedKind);
        let targetKey = objectKey;
        if (typedKind === "image") {
          const normalized = await normalizeImageBufferForUpload(rawBuf, ext, contentType);
          finalBuf = normalized.buffer;
          finalExt = normalized.ext;
          contentType = normalized.contentType;
          if (finalExt !== ext) {
            targetKey = targetKey.replace(/\.[^/.]+$/, "") + finalExt;
          }
        }
        const payloadHash = sha256Hex(finalBuf);
        const signed = buildR2SignedHeaders({
          config,
          method: "PUT",
          objectKey: targetKey,
          payloadHash,
          extraHeaders: {
            "content-type": contentType
          }
        });
        const r2Res = await fetch(signed.url, {
          method: "PUT",
          headers: signed.headers,
          body: new Uint8Array(finalBuf)
        });
        if (!r2Res.ok) {
          const errText = await r2Res.text().catch(() => "");
          res.status(502).json({
            error: `Cloudflare R2 upload failed (${r2Res.status})${errText ? `: ${errText.slice(0, 140)}` : ""}`
          });
          return;
        }
        res.json({
          url: resolveR2AssetUrl(config, targetKey),
          key: targetKey,
          size: finalBuf.length,
          contentType
        });
      };
      if (chunkMeta) {
        if (chunkMeta.chunkIndex === 0) cleanupExpiredChunkDirs(R2_CHUNK_STAGING_ROOT);
        const stageDir = resolveScopedChunkDir(
          R2_CHUNK_STAGING_ROOT,
          authResult.user.uid,
          options.allowMusicUser ? "music-r2" : "admin-r2",
          chunkMeta.uploadId
        );
        if (!stageDir) {
          res.status(400).json({ error: "Invalid R2 chunk staging path." });
          return;
        }
        const chunkTmp = path2.resolve(
          stageDir,
          `.tmp-${chunkMeta.chunkIndex}-${crypto2.randomBytes(4).toString("hex")}`
        );
        const partPath = path2.resolve(stageDir, `part-${chunkMeta.chunkIndex}.bin`);
        const { bytes: chunkBytes } = await streamRequestToFile(req, chunkTmp, MAX_SINGLE_CHUNK_BYTES);
        if (chunkBytes <= 0) {
          fs2.unlink(chunkTmp, () => void 0);
          res.status(400).json({ error: "Uploaded R2 chunk was empty." });
          return;
        }
        await fs2.promises.rename(chunkTmp, partPath);
        if (chunkMeta.chunkIndex < chunkMeta.totalChunks - 1) {
          res.json({
            chunked: true,
            partial: true,
            chunkIndex: chunkMeta.chunkIndex,
            receivedBytes: chunkBytes
          });
          return;
        }
        try {
          const bodyBuffer = await readChunkPartsBuffer(
            stageDir,
            chunkMeta.totalChunks,
            chunkMeta.totalSize
          );
          await fs2.promises.rm(stageDir, { recursive: true, force: true }).catch(() => void 0);
          await uploadNormalizedBufferToR2(bodyBuffer, req.headers["content-type"]);
          return;
        } catch (assembleErr) {
          await fs2.promises.rm(stageDir, { recursive: true, force: true }).catch(() => void 0);
          const message = assembleErr instanceof Error ? assembleErr.message : "R2 chunk assembly failed.";
          res.status(400).json({ error: message });
          return;
        }
      }
      const chunks = [];
      let totalBytes = 0;
      let aborted = false;
      req.on("data", (chunk) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          req.destroy();
          if (!res.headersSent) {
            res.status(413).json({
              error: mediaKind === "video" ? "Video exceeds the 250 MB proxy upload limit. Enable CORS on your R2 bucket for direct multi-gigabyte uploads." : mediaKind === "audio" ? "Audio file exceeds the 100 MB proxy upload limit." : "Image exceeds the 15 MB upload limit."
            });
          }
          return;
        }
        chunks.push(chunk);
      });
      req.on("aborted", () => {
        aborted = true;
      });
      req.on("error", () => {
        aborted = true;
      });
      req.on("end", async () => {
        if (aborted) return;
        if (totalBytes === 0) {
          res.status(400).json({ error: "Uploaded file was empty." });
          return;
        }
        try {
          const bodyBuffer = Buffer.concat(chunks);
          await uploadNormalizedBufferToR2(bodyBuffer, req.headers["content-type"]);
        } catch (err) {
          if (!res.headersSent) {
            const message = err instanceof Error ? err.message : "R2 upload failed.";
            res.status(500).json({ error: message });
          }
        }
      });
      req.resume();
    } catch (err) {
      if (!res.headersSent) {
        const status = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" ? err.status : 500;
        const message = err instanceof Error ? err.message : "R2 upload failed.";
        res.status(status === 499 ? 400 : status).json({ error: message });
      }
    }
  }
  app.post("/api/admin/r2/upload", async (req, res) => {
    await handleR2RawUpload(req, res, { allowMusicUser: false });
  });
  app.post("/api/music/r2/upload", async (req, res) => {
    await handleR2RawUpload(req, res, { allowMusicUser: true });
  });
  app.post(
    "/api/pesajet/webhook",
    express.raw({ type: ["application/json", "application/*+json", "text/plain"], limit: "128kb" }),
    async (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === "string" ? req.body : "");
        if (rawBody.length === 0) {
          res.status(400).json({ error: "Empty webhook payload." });
          return;
        }
        let storeCreds = null;
        try {
          const gwStore = await readGatewayStore();
          storeCreds = gwStore.credentials.pesajet || null;
        } catch {
          storeCreds = null;
        }
        const envCreds = getPesajetEnvCredentials();
        const webhookSecret = (storeCreds?.webhookSecret || envCreds?.webhookSecret || process.env.PESAJET_WEBHOOK_SECRET || "").trim();
        const sigHeader = req.get("x-pesajet-signature") || req.get("pesajet-signature") || req.get("x-pesajet-hmac-sha256") || req.get("x-webhook-signature") || req.get("x-hub-signature-256") || req.get("x-signature") || req.get("signature") || "";
        const tsHeader = req.get("x-pesajet-timestamp") || req.get("x-webhook-timestamp") || req.get("x-timestamp") || "";
        if (!webhookSecret) {
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 401,
            eventType: "UNKNOWN",
            status: "REJECTED",
            maskedRef: "\u2014",
            reason: "Webhook secret is not configured (set PESAJET_WEBHOOK_SECRET or save it in PesaJet settings)."
          });
          res.status(401).json({ error: "Webhook signing secret is not configured." });
          return;
        }
        if (!verifyPesajetWebhookSignature(rawBody, sigHeader, webhookSecret, tsHeader)) {
          const presentSigHeaders = [
            "x-pesajet-signature",
            "pesajet-signature",
            "x-pesajet-hmac-sha256",
            "x-webhook-signature",
            "x-hub-signature-256",
            "x-signature",
            "signature",
            "x-pesajet-timestamp",
            "x-webhook-timestamp",
            "x-timestamp"
          ].filter((name) => Boolean(req.get(name)));
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 401,
            eventType: "UNKNOWN",
            status: "REJECTED",
            maskedRef: "\u2014",
            reason: sigHeader ? `Invalid HMAC-SHA256 signature header (saw: ${presentSigHeaders.join(", ") || "none"}).` : `Missing webhook signature header (saw: ${presentSigHeaders.join(", ") || "none"}).`
          });
          res.status(401).json({ error: "Invalid webhook signature." });
          return;
        }
        let parsed = {};
        try {
          const jsonVal = JSON.parse(rawBody.toString("utf8"));
          if (jsonVal && typeof jsonVal === "object" && !Array.isArray(jsonVal)) {
            parsed = jsonVal;
          }
        } catch {
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 400,
            eventType: "UNKNOWN",
            status: "REJECTED",
            maskedRef: "\u2014",
            reason: "Malformed JSON body."
          });
          res.status(400).json({ error: "Malformed webhook JSON payload." });
          return;
        }
        const dataNode = parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) ? parsed.data : parsed.result && typeof parsed.result === "object" && !Array.isArray(parsed.result) ? parsed.result : parsed.response && typeof parsed.response === "object" && !Array.isArray(parsed.response) ? parsed.response : parsed.payload && typeof parsed.payload === "object" && !Array.isArray(parsed.payload) ? parsed.payload : parsed;
        const payload = dataNode.payment && typeof dataNode.payment === "object" && !Array.isArray(dataNode.payment) ? dataNode.payment : dataNode.transaction && typeof dataNode.transaction === "object" && !Array.isArray(dataNode.transaction) ? dataNode.transaction : dataNode;
        const eventType = String(parsed.event || parsed.type || payload.type || "COLLECTION").trim().toUpperCase();
        const rawStatus = String(
          payload.status ?? payload.paymentStatus ?? payload.payment_status ?? payload.transactionStatus ?? payload.transaction_status ?? payload.state ?? dataNode.status ?? parsed.status ?? ""
        ).trim().toUpperCase();
        const status = [
          "SUCCESS",
          "SUCCEEDED",
          "SUCCESSFUL",
          "COMPLETED",
          "COMPLETE",
          "CONFIRMED",
          "APPROVED",
          "VERIFIED",
          "PAID",
          "SETTLED",
          "TS"
        ].includes(rawStatus) ? "COMPLETED" : [
          "FAILED",
          "FAILURE",
          "DECLINED",
          "REJECTED",
          "CANCELLED",
          "CANCELED",
          "UNSUCCESSFUL",
          "ABORTED",
          "ERROR",
          "VOIDED",
          "EXPIRED",
          "TIMEOUT",
          "TF",
          "REVERSED",
          "INSUFFICIENT_FUNDS",
          "INSUFFICIENT_BALANCE",
          "LOW_BALANCE",
          "NOT_ENOUGH_FUNDS"
        ].includes(rawStatus) ? "FAILED" : "PENDING";
        const readWebhookRef = (value) => {
          if (typeof value === "string" && value.trim()) return value.trim();
          if (typeof value === "number" && Number.isFinite(value)) return String(value);
          return "";
        };
        const providerId = readWebhookRef(payload.transactionId) || readWebhookRef(payload.transaction_id) || readWebhookRef(payload.id);
        const extRef = readWebhookRef(payload.reference) || readWebhookRef(payload.externalReference) || readWebhookRef(payload.external_reference) || readWebhookRef(payload.merchantReference) || readWebhookRef(payload.merchant_reference);
        const providerRef = readWebhookRef(payload.providerReference) || readWebhookRef(payload.provider_reference);
        const rawAmountCandidate = payload.amount ?? payload.totalAmount ?? payload.total_amount ?? payload.grossAmount ?? payload.gross_amount ?? payload.paidAmount ?? payload.paid_amount ?? dataNode.amount ?? dataNode.totalAmount ?? dataNode.grossAmount ?? dataNode.paidAmount ?? parsed.amount;
        const rawAmount = typeof rawAmountCandidate === "string" ? rawAmountCandidate.replace(/,/g, "").trim() : rawAmountCandidate;
        const amount = rawAmount !== void 0 && rawAmount !== null && rawAmount !== "" && Number.isFinite(Number(rawAmount)) ? Number(rawAmount) : null;
        const currencyCandidate = payload.currency ?? dataNode.currency ?? parsed.currency;
        const currency = typeof currencyCandidate === "string" && currencyCandidate.trim() ? currencyCandidate.trim().toUpperCase() : null;
        const readWebhookReason = () => {
          const candidates = [
            payload.failureReason,
            payload.failure_reason,
            payload.reason,
            payload.statusMessage,
            payload.status_message,
            payload.errorDetails,
            payload.details,
            payload.message,
            payload.error,
            parsed.message,
            parsed.error,
            parsed.details
          ];
          const collected = [];
          const pushText = (raw) => {
            if (typeof raw === "string" && raw.trim()) {
              const clean = raw.replace(/[\r\n\t]+/g, " ").trim();
              if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                collected.push(clean);
              }
            } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
              const obj = raw;
              pushText(obj.message ?? obj.description ?? obj.reason ?? obj.error);
            }
          };
          for (const item of candidates) pushText(item);
          for (const arr of [payload.errors, parsed.errors]) {
            if (Array.isArray(arr)) {
              for (const entry2 of arr.slice(0, 3)) pushText(entry2);
            }
          }
          if (collected.length === 0) return "";
          if (/^[A-Z][A-Z0-9_]{2,48}$/.test(collected[0]) && collected.length > 1) {
            return `${collected[0]} - ${collected[1]}`.slice(0, 220);
          }
          return collected[0].slice(0, 220);
        };
        if (eventType.includes("DISBURSEMENT") || eventType.includes("PAYOUT") || String(payload.type || "").toUpperCase() === "DISBURSEMENT") {
          if (providerId || extRef) {
            await ensureWalletLoaded();
            const matchedPayout = persistedWallet.payouts.find(
              (p) => providerId && p.pesajetReferenceId === providerId || extRef && (p.id === extRef || p.pesajetReferenceId === extRef)
            );
            if (matchedPayout && matchedPayout.status === "pending") {
              matchedPayout.disbursementStatus = status === "COMPLETED" ? "SUCCESSFUL" : status;
              if (status === "COMPLETED") {
                matchedPayout.status = "paid";
                matchedPayout.reference = providerRef || providerId || extRef;
                matchedPayout.disbursementError = "";
                matchedPayout.reviewedAtMs = Date.now();
              } else if (status === "FAILED") {
                const failureText = readWebhookReason();
                matchedPayout.disbursementError = failureText ? failureText.replace(/[\r\n\t]+/g, " ").trim().slice(0, 220) : "Transfer failed on PesaJet.";
              }
              await persistWallet();
            }
          }
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: true,
            httpStatus: 200,
            eventType,
            status,
            maskedRef: maskReferenceForDiag(extRef || providerId),
            reason: "Disbursement webhook verified."
          });
          res.json({ received: true });
          return;
        }
        const rawCollectionReason = status === "COMPLETED" ? "" : readWebhookReason();
        const collectionReason = rawCollectionReason ? rawCollectionReason.replace(/[\r\n\t]+/g, " ").trim().slice(0, 220) : null;
        const altRefs = [extRef, providerId, providerRef].filter(Boolean);
        const entry = {
          status,
          amount,
          currency,
          reference: extRef || providerId || null,
          alternateReferences: [...new Set(altRefs)],
          reason: collectionReason,
          receivedAt: Date.now()
        };
        if (providerId) recordPesajetWebhookEvent(providerId, entry);
        if (extRef) recordPesajetWebhookEvent(extRef, entry);
        if (providerRef) recordPesajetWebhookEvent(providerRef, entry);
        recordPesajetWebhookDiag({
          receivedAtMs: Date.now(),
          accepted: true,
          httpStatus: 200,
          eventType,
          status,
          maskedRef: maskReferenceForDiag(extRef || providerId),
          reason: collectionReason || "Collection webhook verified."
        });
        res.json({ received: true });
      } catch {
        res.status(500).json({ error: "Unable to process PesaJet webhook." });
      }
    }
  );
  app.use(express.json({ limit: "512kb" }));
  app.use(securityShield.bodyInspectionMiddleware);
  app.get("/api/admin/r2/credentials", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const adminCreds = loadAdminR2Credentials();
      const hasEnv = Boolean(
        process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME
      );
      const hasKeysInEnv = Boolean(
        (adminCreds?.accessKeyId || process.env.R2_ACCESS_KEY_ID?.trim()) && (adminCreds?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY?.trim())
      );
      res.json({
        configured: Boolean(adminCreds || hasEnv),
        source: adminCreds ? "admin" : hasEnv ? "environment" : "none",
        hasKeysInEnv,
        accountId: adminCreds?.accountId || process.env.R2_ACCOUNT_ID || "",
        bucket: adminCreds?.bucket || process.env.R2_BUCKET_NAME || "",
        publicUrl: adminCreds?.publicUrl || process.env.R2_PUBLIC_URL || ""
      });
    } catch {
      res.status(500).json({ error: "Unable to check R2 credentials." });
    }
  });
  app.put("/api/admin/r2/credentials", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const body = req.body || {};
      const existingAdminCreds = loadAdminR2Credentials();
      const parsedAccount = parseR2AccountIdInput(
        String(body.accountId || "").trim() || existingAdminCreds?.accountId || process.env.R2_ACCOUNT_ID?.trim() || ""
      );
      const accountId = parsedAccount.accountId;
      const accessKeyId = String(body.accessKeyId || "").trim() || existingAdminCreds?.accessKeyId || process.env.R2_ACCESS_KEY_ID?.trim() || "";
      const secretAccessKey = String(body.secretAccessKey || "").trim() || existingAdminCreds?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
      const bucket = String(body.bucket || "").trim();
      const publicUrl = String(body.publicUrl || "").trim();
      const requestedJurisdiction = body.jurisdiction ? normalizeR2Jurisdiction(String(body.jurisdiction)) : parsedAccount.inferredJurisdiction ?? null;
      if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
        res.status(400).json({ error: "Account ID, Access Key ID, Secret Access Key, and Bucket Name are required." });
        return;
      }
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
        res.status(400).json({ error: "Invalid Cloudflare Account ID format." });
        return;
      }
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
        res.status(400).json({ error: "Invalid R2 bucket name format." });
        return;
      }
      const normalizedPublicUrl = publicUrl ? validatePaymentBackendUrl(publicUrl) : null;
      if (publicUrl && !normalizedPublicUrl) {
        res.status(400).json({ error: "Public CDN Domain URL must be a valid public https:// URL." });
        return;
      }
      const candidates = requestedJurisdiction ? [requestedJurisdiction] : ["default", "eu"];
      let matchedJurisdiction = candidates[0];
      let matchedConfig = null;
      let lastStatus = 0;
      let lastErrText = "";
      for (const jurisdiction of candidates) {
        const testConfig = {
          accountId,
          accessKeyId,
          secretAccessKey,
          bucket,
          jurisdiction,
          host: buildR2Host(accountId, jurisdiction),
          publicUrl: normalizedPublicUrl
        };
        const signed = buildR2SignedHeaders({
          config: testConfig,
          method: "GET",
          query: { "list-type": "2", "max-keys": "1" }
        });
        const testRes = await fetch(signed.url, { headers: signed.headers });
        lastStatus = testRes.status;
        if (testRes.ok) {
          matchedJurisdiction = jurisdiction;
          matchedConfig = testConfig;
          break;
        }
        lastErrText = await testRes.text().catch(() => "");
        if (testRes.status !== 404) {
          break;
        }
      }
      if (!matchedConfig) {
        res.status(400).json({
          error: lastStatus === 404 ? `R2 bucket "${bucket}" was not found. Enter the exact bucket name from your Cloudflare R2 dashboard.` : `R2 credential test failed (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 120)}` : ""}. Verify your Account ID, Access Key, and Secret Key.`
        });
        return;
      }
      const payload = {
        accountId,
        accessKeyId,
        secretAccessKey,
        bucket,
        jurisdiction: matchedJurisdiction,
        publicUrl: matchedConfig.publicUrl,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      fs2.mkdirSync(path2.dirname(R2_CREDENTIALS_FILE), { recursive: true });
      fs2.writeFileSync(R2_CREDENTIALS_FILE, JSON.stringify(payload, null, 2), "utf8");
      res.json({ saved: true, configured: true, source: "admin", jurisdiction: matchedJurisdiction });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save R2 credentials.";
      res.status(500).json({ error: message });
    }
  });
  app.delete("/api/admin/r2/credentials", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      if (fs2.existsSync(R2_CREDENTIALS_FILE)) {
        fs2.unlinkSync(R2_CREDENTIALS_FILE);
      }
      const hasEnv = Boolean(
        process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME
      );
      res.json({
        deleted: true,
        configured: hasEnv,
        source: hasEnv ? "environment" : "none"
      });
    } catch {
      res.status(500).json({ error: "Failed to remove R2 credentials." });
    }
  });
  app.get("/api/admin/r2/status", async (req, res) => {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
    if (!isAdminCaller) {
      res.status(403).json({ error: "Admin access is required." });
      return;
    }
    const config = getR2Config();
    res.json({
      configured: Boolean(config),
      bucket: config?.bucket ?? null,
      hasPublicUrl: Boolean(config?.publicUrl),
      publicUrl: config?.publicUrl ?? null
    });
  });
  async function handleR2Presign(req, res, options) {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to upload to R2." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: "Admin access is required to upload to R2." });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: "An active music upload pass is required to upload songs." });
          return;
        }
      }
      const config = getR2Config();
      if (!config) {
        res.status(503).json({
          error: "Cloudflare R2 is not configured. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in Settings -> Secrets."
        });
        return;
      }
      const body = req.body || {};
      const rawFilename = String(body.filename || "upload").trim();
      const mediaKind = String(body.kind || (options.allowMusicUser ? "audio" : "video")).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== "audio" && mediaKind !== "image") {
          res.status(400).json({ error: "Music uploads only support audio files and artwork images." });
          return;
        }
      } else if (mediaKind !== "video" && mediaKind !== "image" && mediaKind !== "audio") {
        res.status(400).json({ error: "Media kind must be video, audio, or image." });
        return;
      }
      const ext = resolveUploadExtension(rawFilename, body.contentType, mediaKind) || ".jpg";
      const allowedExts = mediaKind === "video" ? ALLOWED_VIDEO_EXTS : mediaKind === "audio" ? ALLOWED_AUDIO_EXTS : ALLOWED_IMAGE_EXTS;
      if (mediaKind !== "image" && !allowedExts.has(ext)) {
        res.status(400).json({
          error: mediaKind === "video" ? "Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG." : "Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC."
        });
        return;
      }
      const folder = mediaKind === "video" ? "media/videos" : mediaKind === "audio" ? "media/audio" : "media/posters";
      const baseSlug = path2.basename(rawFilename, ext).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || mediaKind;
      const objectKey = `${folder}/${Date.now()}-${crypto2.randomBytes(4).toString("hex")}-${baseSlug}${ext}`;
      const typedKind = mediaKind;
      const contentType = normalizeMediaContentType(body.contentType, ext, typedKind);
      const uploadUrl = createR2PresignedPutUrl(config, objectKey, 900);
      res.json({
        uploadUrl,
        objectKey,
        publicUrl: resolveR2AssetUrl(config, objectKey),
        contentType
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to presign R2 upload.";
      res.status(500).json({ error: message });
    }
  }
  app.post("/api/admin/r2/presign", async (req, res) => {
    await handleR2Presign(req, res, { allowMusicUser: false });
  });
  app.get("/api/music/r2/status", async (req, res) => {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
    const hasMusicPass = isAdminCaller ? true : await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
    if (!hasMusicPass) {
      res.status(403).json({ error: "Music upload pass required." });
      return;
    }
    const config = getR2Config();
    res.json({
      configured: Boolean(config),
      bucket: config?.bucket ?? null,
      hasPublicUrl: Boolean(config?.publicUrl),
      publicUrl: config?.publicUrl ?? null
    });
  });
  app.post("/api/music/r2/presign", async (req, res) => {
    await handleR2Presign(req, res, { allowMusicUser: true });
  });
  app.get("/api/admin/r2/objects", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to inspect R2 storage." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to browse R2 storage." });
        return;
      }
      const config = getR2Config();
      if (!config) {
        res.json({ configured: false, files: [] });
        return;
      }
      const signed = buildR2SignedHeaders({
        config,
        method: "GET",
        query: {
          "list-type": "2"
        }
      });
      const r2Res = await fetch(signed.url, { headers: signed.headers });
      if (!r2Res.ok) {
        const errBody = await r2Res.text().catch(() => "");
        res.status(502).json({
          error: `Unable to list Cloudflare R2 bucket (${r2Res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ""}`
        });
        return;
      }
      const xml = await r2Res.text();
      const contentsMatches = xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g);
      const files = [];
      for (const match of contentsMatches) {
        const block = match[1];
        const keyRaw = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
        if (!keyRaw) continue;
        const key = decodeXmlEntities(keyRaw).trim();
        const validKey = validateR2ObjectKey(key);
        if (!validKey) continue;
        const sizeStr = /<Size>(\d+)<\/Size>/.exec(block)?.[1] || "0";
        const modStr = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1] || "";
        const ext = path2.extname(validKey).toLowerCase();
        const isAudio = validKey.startsWith("media/audio/") || ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_VIDEO_EXTS.has(ext);
        const isVideo = !isAudio && ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isAudio && !isImage) continue;
        const kind = isAudio ? "audio" : isVideo ? "video" : "image";
        const parsedMs = modStr ? Date.parse(modStr) : Date.now();
        files.push({
          id: `r2-${validKey.replace(/[^a-zA-Z0-9_-]+/g, "-")}`.slice(0, 120),
          name: path2.basename(validKey),
          path: validKey,
          url: resolveR2AssetUrl(config, validKey),
          kind,
          contentType: inferContentTypeFromExt(ext, kind),
          sizeBytes: Number(sizeStr) || 0,
          provider: "r2",
          createdAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now()
        });
      }
      files.sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({ configured: true, files });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to list R2 objects.";
      res.status(500).json({ error: message });
    }
  });
  app.delete("/api/admin/r2/object", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to delete R2 objects." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to delete R2 objects." });
        return;
      }
      const config = getR2Config();
      if (!config) {
        res.status(503).json({ error: "Cloudflare R2 is not configured." });
        return;
      }
      const rawKey = String(
        req.body?.key || req.query.key || ""
      );
      const objectKey = validateR2ObjectKey(rawKey);
      if (!objectKey) {
        res.status(400).json({ error: "Valid R2 object key is required." });
        return;
      }
      const signed = buildR2SignedHeaders({
        config,
        method: "DELETE",
        objectKey
      });
      const r2Res = await fetch(signed.url, {
        method: "DELETE",
        headers: signed.headers
      });
      if (!r2Res.ok && r2Res.status !== 404) {
        res.status(502).json({ error: `Failed to delete R2 object (${r2Res.status}).` });
        return;
      }
      res.json({ deleted: true, key: objectKey });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete R2 object.";
      res.status(500).json({ error: message });
    }
  });
  const toFirestoreValue = (value) => {
    if (value === null || value === void 0) return { nullValue: null };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number" && Number.isInteger(value)) return { integerValue: String(value) };
    if (Array.isArray(value)) {
      return { arrayValue: { values: value.map((item) => toFirestoreValue(item)) } };
    }
    if (typeof value === "object") {
      const fields = {};
      for (const [k, v] of Object.entries(value)) {
        if (v !== void 0) fields[k] = toFirestoreValue(v);
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(value) };
  };
  const fromFirestoreValue = (value) => {
    if (!value) return void 0;
    if ("stringValue" in value) return value.stringValue;
    if ("booleanValue" in value) return value.booleanValue;
    if ("integerValue" in value) return Number(value.integerValue);
    if ("nullValue" in value) return null;
    if ("arrayValue" in value) {
      return (value.arrayValue.values || []).map((item) => fromFirestoreValue(item));
    }
    if ("mapValue" in value) {
      const result = {};
      for (const [k, v] of Object.entries(value.mapValue.fields || {})) {
        result[k] = fromFirestoreValue(v);
      }
      return result;
    }
    return void 0;
  };
  const firestoreDocPath = (collectionPath, docId) => `projects/${firebaseProjectId}/databases/${firebaseDatabaseId}/documents/${collectionPath}/${docId}`;
  const firestoreBaseUrl = () => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(firebaseDatabaseId)}`;
  async function firestoreGetDoc(collectionPath, docId, idToken) {
    if (!firebaseProjectId) return null;
    try {
      const headers = {};
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch(
        `${firestoreBaseUrl()}/documents/${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`,
        { headers, signal: AbortSignal.timeout(4e3) }
      );
      if (!res.ok) return null;
      const raw = await res.json();
      const parsed = {};
      for (const [k, v] of Object.entries(raw.fields || {})) {
        parsed[k] = fromFirestoreValue(v);
      }
      return parsed;
    } catch {
      return null;
    }
  }
  async function firestoreListDocs(collectionPath, idToken) {
    if (!firebaseProjectId || !idToken) return [];
    try {
      const res = await fetch(
        `${firestoreBaseUrl()}/documents/${encodeURIComponent(collectionPath)}?pageSize=100`,
        {
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(4500)
        }
      );
      if (!res.ok) return [];
      const raw = await res.json();
      return (raw.documents || []).map((docItem) => {
        const parsed = {};
        for (const [k, v] of Object.entries(docItem.fields || {})) {
          parsed[k] = fromFirestoreValue(v);
        }
        return parsed;
      });
    } catch {
      return [];
    }
  }
  async function firestoreCommitWrite(params) {
    if (!firebaseProjectId) return;
    const encodedFields = {};
    for (const [k, v] of Object.entries(params.fields)) {
      if (v !== void 0) encodedFields[k] = toFirestoreValue(v);
    }
    const write = {
      update: {
        name: firestoreDocPath(params.collectionPath, params.docId),
        fields: encodedFields
      },
      updateTransforms: params.timestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: "REQUEST_TIME"
      }))
    };
    const timestampSet = new Set(params.timestampFields);
    const maskPaths = (params.updateMaskFields || []).filter(
      (fieldPath) => !timestampSet.has(fieldPath) && Object.hasOwn(encodedFields, fieldPath)
    );
    if (maskPaths.length) {
      write.updateMask = { fieldPaths: maskPaths };
    }
    const res = await fetch(`${firestoreBaseUrl()}/documents:commit`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.idToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ writes: [write] }),
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Firestore sync failed (${res.status}): ${errText.slice(0, 180)}`);
    }
  }
  async function firestoreDeleteDoc(collectionPath, docId, idToken) {
    if (!firebaseProjectId) return;
    await fetch(
      `${firestoreBaseUrl()}/documents/${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(4e3)
      }
    ).catch(() => void 0);
  }
  async function syncGatewayDocToFirestore(params) {
    const existingDoc = await firestoreGetDoc("payment_gateways", params.gateway.id, params.idToken);
    const mutableFields = {
      name: params.gateway.name,
      description: params.gateway.description,
      kind: params.gateway.kind,
      presetProvider: params.gateway.presetProvider,
      checkoutMode: params.gateway.checkoutMode,
      phoneRequired: params.gateway.phoneRequired,
      networks: params.gateway.networks,
      fields: params.gateway.fields,
      configured: params.configured,
      validatedAt: params.validatedAt,
      updatedBy: params.adminUid
    };
    if (params.gateway.kind === "custom" && params.gateway.customConfig) {
      mutableFields.customConfig = params.gateway.customConfig;
    }
    if (existingDoc) {
      await firestoreCommitWrite({
        collectionPath: "payment_gateways",
        docId: params.gateway.id,
        fields: mutableFields,
        timestampFields: ["updatedAt"],
        updateMaskFields: Object.keys(mutableFields),
        idToken: params.idToken
      });
    } else {
      await firestoreCommitWrite({
        collectionPath: "payment_gateways",
        docId: params.gateway.id,
        fields: {
          id: params.gateway.id,
          ...mutableFields,
          createdBy: params.adminUid
        },
        timestampFields: ["createdAt", "updatedAt"],
        idToken: params.idToken
      });
    }
  }
  async function syncEncryptedSecretToFirestore(params) {
    const envelope = encryptGatewaySecretEnvelope(params.gatewayId, params.credentials);
    const existingDoc = await firestoreGetDoc("payment_gateway_secrets", params.gatewayId, params.idToken);
    const mutableFields = {
      algorithm: envelope.algorithm,
      iv: envelope.iv,
      tag: envelope.tag,
      data: envelope.data,
      updatedBy: params.adminUid
    };
    await firestoreCommitWrite({
      collectionPath: "payment_gateway_secrets",
      docId: params.gatewayId,
      fields: existingDoc ? mutableFields : { id: envelope.id, ...mutableFields },
      timestampFields: ["updatedAt"],
      updateMaskFields: existingDoc ? Object.keys(mutableFields) : void 0,
      idToken: params.idToken
    });
  }
  async function syncActiveGatewaySummaryToFirestore(params) {
    const existingDoc = await firestoreGetDoc("settings", "payment", params.idToken);
    const fields = {
      activeGatewayId: params.gateway.id,
      activeGatewayName: params.gateway.name,
      activeCheckoutMode: params.gateway.checkoutMode,
      activePhoneRequired: params.gateway.phoneRequired,
      activeNetworks: params.gateway.networks,
      updatedBy: params.adminUid
    };
    await firestoreCommitWrite({
      collectionPath: "settings",
      docId: "payment",
      fields,
      timestampFields: ["updatedAt"],
      updateMaskFields: existingDoc ? Object.keys(fields) : void 0,
      idToken: params.idToken
    });
  }
  async function hydrateGatewayStoreFromFirestore(idToken) {
    const store = await readGatewayStore();
    const [fsGateways, fsSecrets, fsPaymentSettings] = await Promise.all([
      firestoreListDocs("payment_gateways", idToken),
      firestoreListDocs("payment_gateway_secrets", idToken),
      firestoreGetDoc("settings", "payment", idToken)
    ]);
    const mergedGateways = [...BUILTIN_GATEWAY_DEFINITIONS];
    const customById = /* @__PURE__ */ new Map();
    for (const existingCustom of store.gateways) {
      if (existingCustom.kind === "custom" && existingCustom.customConfig) {
        customById.set(existingCustom.id, existingCustom);
      }
    }
    let dirty = false;
    for (const rawDoc of fsGateways) {
      const id = typeof rawDoc.id === "string" ? rawDoc.id.trim() : "";
      if (!id) continue;
      if (isPresetProviderId(id)) {
        const validatedAt = typeof rawDoc.validatedAt === "string" ? rawDoc.validatedAt : "";
        if (validatedAt && !store.validatedAt[id]) {
          store.validatedAt[id] = validatedAt;
          dirty = true;
        }
        continue;
      }
      if (rawDoc.kind === "custom" && rawDoc.customConfig && typeof rawDoc.customConfig === "object") {
        try {
          const customDef = validateCustomGatewayDefinitionInput(rawDoc, Array.from(customById.values()));
          customById.set(customDef.id, customDef);
          const validatedAt = typeof rawDoc.validatedAt === "string" ? rawDoc.validatedAt : "";
          if (validatedAt && !store.validatedAt[customDef.id]) {
            store.validatedAt[customDef.id] = validatedAt;
            dirty = true;
          }
        } catch {
        }
      }
    }
    const nextCustomList = Array.from(customById.values());
    if (nextCustomList.length !== store.gateways.length || nextCustomList.some((g, i) => store.gateways[i]?.id !== g.id)) {
      store.gateways = nextCustomList;
      dirty = true;
    }
    mergedGateways.push(...nextCustomList);
    for (const secretDoc of fsSecrets) {
      const id = typeof secretDoc.id === "string" ? secretDoc.id.trim() : "";
      if (!id || store.credentials[id]) continue;
      if (!resolveGatewayDefinition(id, mergedGateways)) continue;
      if (secretDoc.algorithm === "aes-256-gcm" && typeof secretDoc.iv === "string" && typeof secretDoc.tag === "string" && typeof secretDoc.data === "string") {
        const decrypted = decryptGatewaySecretEnvelope(secretDoc);
        if (decrypted) {
          store.credentials[id] = decrypted;
          store.validatedAt[id] ||= (/* @__PURE__ */ new Date()).toISOString();
          dirty = true;
        }
      }
    }
    if (store.activeGateway !== DEFAULT_PAYMENT_GATEWAY_ID) {
      store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      dirty = true;
    }
    if (dirty) {
      await writeGatewayStore(store, "firestore-sync").catch(() => void 0);
    }
    return {
      store,
      allGateways: mergedGateways,
      fsGateways,
      fsSecrets,
      fsPaymentSettings
    };
  }
  async function reconcileVaultGatewaysToFirestore(params) {
    const fsGatewayById = /* @__PURE__ */ new Map();
    for (const docItem of params.fsGateways) {
      if (typeof docItem.id === "string" && docItem.id) {
        fsGatewayById.set(docItem.id, docItem);
      }
    }
    const fsSecretIds = new Set(
      params.fsSecrets.map((docItem) => typeof docItem.id === "string" ? docItem.id : "").filter(Boolean)
    );
    const tasks = [];
    for (const id of Object.keys(params.store.credentials)) {
      const creds = params.store.credentials[id];
      const validatedAt = params.store.validatedAt[id];
      if (!creds || !validatedAt) continue;
      const gatewayDef = resolveGatewayDefinition(id, params.allGateways);
      if (!gatewayDef) continue;
      const fsDoc = fsGatewayById.get(id);
      if (!fsDoc || fsDoc.configured !== true) {
        tasks.push(
          syncGatewayDocToFirestore({
            gateway: gatewayDef,
            configured: true,
            validatedAt,
            adminUid: params.adminUid,
            idToken: params.idToken
          })
        );
      }
      if (!fsSecretIds.has(id)) {
        tasks.push(
          syncEncryptedSecretToFirestore({
            gatewayId: id,
            credentials: creds,
            adminUid: params.adminUid,
            idToken: params.idToken
          })
        );
      }
    }
    const activeId = params.store.activeGateway;
    const fsActiveId = typeof params.fsPaymentSettings?.activeGatewayId === "string" ? params.fsPaymentSettings.activeGatewayId : "";
    if (activeId && activeId !== fsActiveId && params.store.credentials[activeId]) {
      const activeDef = resolveGatewayDefinition(activeId, params.allGateways);
      if (activeDef) {
        tasks.push(
          syncActiveGatewaySummaryToFirestore({
            gateway: activeDef,
            adminUid: params.adminUid,
            idToken: params.idToken
          })
        );
      }
    }
    if (tasks.length > 0) {
      await Promise.all(tasks).catch(() => void 0);
    }
  }
  function toPublicActiveGateway(details) {
    const networks = details.networks === "mtn-airtel" ? [
      { id: "mtn", label: "MTN MoMo" },
      { id: "airtel", label: "Airtel Money" }
    ] : details.id === "airtel" ? [{ id: "airtel", label: "Airtel Money" }] : details.id === "mtn" ? [{ id: "mtn", label: "MTN MoMo" }] : [];
    return {
      id: details.id,
      name: details.name,
      checkoutMode: details.checkoutMode,
      phoneRequired: details.phoneRequired,
      networks
    };
  }
  app.get("/api/payments/config", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      let activeGateway = null;
      let storeGateways = [];
      try {
        const store = await readGatewayStore();
        storeGateways = store.gateways;
        if (store.credentials[DEFAULT_PAYMENT_GATEWAY_ID] && store.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID]) {
          activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        } else if (store.activeGateway && store.credentials[store.activeGateway] && store.validatedAt[store.activeGateway]) {
          activeGateway = store.activeGateway;
        } else {
          const fallbackConfiguredId = Object.keys(store.credentials).find(
            (id) => Boolean(store.credentials[id] && store.validatedAt[id])
          );
          if (fallbackConfiguredId) {
            activeGateway = fallbackConfiguredId;
          }
        }
      } catch {
      }
      if (!activeGateway && getPesajetEnvCredentials()) {
        activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      }
      const details = activeGateway ? resolveGatewayDefinition(activeGateway, storeGateways) : void 0;
      res.json({
        gateway: details ? toPublicActiveGateway(details) : null,
        configured: Boolean(details),
        activeGatewayId: details ? details.id : null
      });
    } catch (err) {
      console.error(
        "[payments] GET /api/payments/config failed:",
        err instanceof Error ? err.message : err
      );
      if (getPesajetEnvCredentials()) {
        const details = getPaymentGateway(DEFAULT_PAYMENT_GATEWAY_ID);
        res.json({
          gateway: details ? toPublicActiveGateway(details) : null,
          configured: Boolean(details),
          activeGatewayId: details ? details.id : null
        });
        return;
      }
      res.status(503).json({ error: "Payment gateway settings are unavailable." });
    }
  });
  let initialSetupLockQueue = Promise.resolve();
  async function runWithInitialSetupLock(task) {
    const prev = initialSetupLockQueue;
    let release;
    initialSetupLockQueue = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
  }
  async function getFirstTimeGatewaySetupState() {
    const [store, fsSettings] = await Promise.all([
      readGatewayStore(),
      firestoreGetDoc("settings", "payment").catch(() => null)
    ]);
    const rawFsActiveId = typeof fsSettings?.activeGatewayId === "string" ? fsSettings.activeGatewayId.trim() : "";
    const fsActiveId = rawFsActiveId && resolveGatewayDefinition(rawFsActiveId, store.gateways) ? rawFsActiveId : "";
    const envActiveFallback = getPesajetEnvCredentials() ? DEFAULT_PAYMENT_GATEWAY_ID : "";
    const hasServerCredentials = hasConfiguredGatewayCredentials(store) || Boolean(envActiveFallback);
    const unlocked = isInitialGatewaySetupUnlocked(store, fsActiveId || envActiveFallback);
    return {
      unlocked,
      hasConfiguredGateway: hasServerCredentials,
      activeGateway: hasServerCredentials ? store.activeGateway || DEFAULT_PAYMENT_GATEWAY_ID : fsActiveId || DEFAULT_PAYMENT_GATEWAY_ID,
      store
    };
  }
  app.get("/api/payments/gateway-setup-state", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const state = await getFirstTimeGatewaySetupState();
      res.json({
        unlocked: state.unlocked,
        hasConfiguredGateway: state.hasConfiguredGateway,
        activeGateway: state.activeGateway,
        gateways: BUILTIN_GATEWAY_DEFINITIONS
      });
    } catch {
      res.status(503).json({ error: "Unable to check payment gateway setup status." });
    }
  });
  async function resolveGatewayCallerAccess(req) {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      return { authResult: null, verifiedAdmin: false };
    }
    const verifiedAdmin = isServerRootOwner(authResult.user);
    return { authResult, verifiedAdmin };
  }
  function sendLockedSetupRejection(res, authResult) {
    if (!authResult) {
      res.status(401).json({
        error: "Initial payment gateway setup is locked. Log in as the owner account to update keys."
      });
      return;
    }
    if (!authResult.user.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.has(authResult.user.email.trim().toLowerCase())) {
      res.status(403).json({
        error: "Initial payment gateway setup is locked. Verify your email address (check your inbox or log in with Google) to update payment gateways."
      });
      return;
    }
    res.status(403).json({
      error: "Initial payment gateway setup is locked. Owner account access is required."
    });
  }
  async function requireVerifiedGatewayAdmin(req, res) {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: "Authentication required." });
      return null;
    }
    if (!isServerRootOwner(authResult.user)) {
      if (!authResult.user.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.has((authResult.user.email || "").trim().toLowerCase())) {
        res.status(403).json({
          error: "Verify your email address (check your inbox or log in with Google) to manage payment gateways."
        });
        return null;
      }
      res.status(403).json({ error: "Owner account access is required to manage payment gateways." });
      return null;
    }
    return authResult;
  }
  app.get("/api/admin/payment-gateways", async (req, res) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      let hydrated;
      try {
        hydrated = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        await reconcileVaultGatewaysToFirestore({
          ...hydrated,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken
        });
      } catch (hydrateErr) {
        console.warn(
          "[gateways] hydration failed, falling back to local store:",
          hydrateErr instanceof Error ? hydrateErr.message : hydrateErr
        );
        const fallbackStore = await readGatewayStore().catch(
          () => ({
            activeGateway: null,
            credentials: {},
            validatedAt: {},
            gateways: []
          })
        );
        hydrated = {
          store: fallbackStore,
          allGateways: [...BUILTIN_GATEWAY_DEFINITIONS, ...fallbackStore.gateways],
          fsGateways: [],
          fsSecrets: [],
          fsPaymentSettings: null
        };
      }
      const { store, allGateways, fsGateways, fsSecrets, fsPaymentSettings } = hydrated;
      const rawFsActiveId = typeof fsPaymentSettings?.activeGatewayId === "string" ? fsPaymentSettings.activeGatewayId.trim() : "";
      const fsActiveId = rawFsActiveId && resolveGatewayDefinition(rawFsActiveId, allGateways) ? rawFsActiveId : "";
      const fsConfiguredIds = new Set(
        fsGateways.filter((docItem) => docItem.configured === true && typeof docItem.id === "string").map((docItem) => String(docItem.id))
      );
      const fsSecretIds = new Set(
        fsSecrets.filter((docItem) => typeof docItem.id === "string").map((docItem) => String(docItem.id))
      );
      const pesapalState = await getPesapalCredentialState().catch(() => ({
        credentials: null,
        source: "none"
      }));
      const pesajetEnvCreds = getPesajetEnvCredentials();
      const configured = {};
      const staleConfigured = [];
      const validatedAt = {};
      for (const gw of allGateways) {
        const isPesapalEnv = gw.id === "pesapal" && Boolean(pesapalState.credentials);
        const isPesajetEnv = gw.id === "pesajet" && Boolean(pesajetEnvCreds);
        const isStoreReady = Boolean(store.credentials[gw.id] && store.validatedAt[gw.id]);
        const isReady = isStoreReady || isPesapalEnv || isPesajetEnv;
        configured[gw.id] = isReady;
        if (store.validatedAt[gw.id]) {
          validatedAt[gw.id] = store.validatedAt[gw.id];
        }
        if (!isReady && (fsConfiguredIds.has(gw.id) || fsSecretIds.has(gw.id) || fsActiveId === gw.id)) {
          staleConfigured.push(gw.id);
        }
      }
      const activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      const persistentKeyConfigured = Boolean(
        (process.env.GATEWAY_SECRETS_KEY || "").trim() || (process.env.SUPABASE_URL || "").trim() && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim()
      );
      res.json({
        activeGateway,
        configured,
        staleConfigured,
        persistentKeyConfigured,
        validatedAt,
        gateways: allGateways
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load payment gateway settings.";
      console.error("[gateways] GET /api/admin/payment-gateways failed:", message);
      res.status(503).json({ error: message });
    }
  });
  app.post("/api/admin/payment-gateways", async (req, res) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const { store, allGateways } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
      const gatewayDef = validateCustomGatewayDefinitionInput(body, store.gateways);
      if (gatewayDef.customConfig) {
        await assertSafeCustomGatewayUrl(gatewayDef.customConfig.initializeUrl);
        await assertSafeCustomGatewayUrl(
          gatewayDef.customConfig.statusUrl.replaceAll("{{reference}}", "probe")
        );
        if (gatewayDef.customConfig.healthUrl) {
          await assertSafeCustomGatewayUrl(gatewayDef.customConfig.healthUrl);
        }
      }
      const nextCustom = store.gateways.filter((g) => g.id !== gatewayDef.id);
      nextCustom.push(gatewayDef);
      store.gateways = nextCustom;
      await writeGatewayStore(store, authResult.user.uid);
      try {
        await syncGatewayDocToFirestore({
          gateway: gatewayDef,
          configured: Boolean(store.credentials[gatewayDef.id] && store.validatedAt[gatewayDef.id]),
          validatedAt: store.validatedAt[gatewayDef.id] || "",
          adminUid: authResult.user.uid,
          idToken: authResult.idToken
        });
      } catch (syncErr) {
        console.warn(
          `Custom gateway backup sync warning for ${gatewayDef.id}:`,
          syncErr instanceof Error ? syncErr.message : String(syncErr)
        );
      }
      const merged = [
        ...BUILTIN_GATEWAY_DEFINITIONS,
        ...store.gateways
      ];
      res.status(201).json({
        gateway: gatewayDef,
        gateways: merged.length ? merged : allGateways
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to add payment gateway.";
      res.status(400).json({ error: message });
    }
  });
  app.delete("/api/admin/payment-gateways/:provider", async (req, res) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const provider = String(req.params.provider || "").trim();
      if (isPresetProviderId(provider)) {
        res.status(400).json({ error: "Built-in gateways cannot be deleted. Disconnect keys instead." });
        return;
      }
      const { store, fsPaymentSettings } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
      const exists = store.gateways.some((g) => g.id === provider);
      if (!exists) {
        res.status(404).json({ error: "Custom payment gateway not found." });
        return;
      }
      store.gateways = store.gateways.filter((g) => g.id !== provider);
      delete store.credentials[provider];
      delete store.validatedAt[provider];
      const fsActiveId = typeof fsPaymentSettings?.activeGatewayId === "string" ? fsPaymentSettings.activeGatewayId : "";
      const wasActive = store.activeGateway === provider || fsActiveId === provider;
      if (store.activeGateway !== DEFAULT_PAYMENT_GATEWAY_ID) {
        store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      }
      await writeGatewayStore(store, authResult.user.uid);
      const tasks = [
        firestoreDeleteDoc("payment_gateway_secrets", provider, authResult.idToken),
        firestoreDeleteDoc("payment_gateways", provider, authResult.idToken)
      ];
      if (wasActive) {
        const defaultDef = getPaymentGateway(DEFAULT_PAYMENT_GATEWAY_ID);
        if (defaultDef) {
          tasks.push(
            syncActiveGatewaySummaryToFirestore({
              gateway: defaultDef,
              adminUid: authResult.user.uid,
              idToken: authResult.idToken
            })
          );
        }
      }
      const syncResults = await Promise.allSettled(tasks);
      const failedSyncs = syncResults.filter(
        (result) => result.status === "rejected"
      );
      if (failedSyncs.length > 0) {
        console.warn(
          `Custom gateway delete backup sync warning for ${provider}:`,
          failedSyncs.map((f) => f.reason instanceof Error ? f.reason.message : String(f.reason))
        );
      }
      res.json({ deleted: true, id: provider, activeGateway: store.activeGateway });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to delete custom payment gateway.";
      res.status(400).json({ error: message });
    }
  });
  app.put("/api/admin/payment-gateways/active", async (req, res) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const provider = String(req.body?.provider || "").trim();
      if (provider !== DEFAULT_PAYMENT_GATEWAY_ID) {
        res.status(400).json({
          error: "PesaJet is permanently set as the default payment gateway."
        });
        return;
      }
      const { store, allGateways } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
      const gatewayDef = resolveGatewayDefinition(provider, allGateways);
      if (!gatewayDef) {
        res.status(400).json({ error: "Selected payment gateway was not found." });
        return;
      }
      let credentials = store.credentials[provider] && store.validatedAt[provider] ? store.credentials[provider] : void 0;
      if (!credentials && provider === "pesajet") {
        const pesajetEnv = getPesajetEnvCredentials();
        if (pesajetEnv) {
          credentials = pesajetEnv;
        }
      }
      if (!credentials) {
        res.status(400).json({ error: `Save and validate ${gatewayDef.name} credentials before activating.` });
        return;
      }
      await testGatewayCredentials(provider, credentials, gatewayDef);
      const validatedAt = (/* @__PURE__ */ new Date()).toISOString();
      store.activeGateway = provider;
      if (store.credentials[provider]) {
        store.validatedAt[provider] = validatedAt;
      }
      await writeGatewayStore(store, authResult.user.uid);
      const syncResults = await Promise.allSettled([
        syncGatewayDocToFirestore({
          gateway: gatewayDef,
          configured: true,
          validatedAt,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken
        }),
        syncActiveGatewaySummaryToFirestore({
          gateway: gatewayDef,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken
        })
      ]);
      const failedSyncs = syncResults.filter(
        (result) => result.status === "rejected"
      );
      if (failedSyncs.length > 0) {
        console.warn(
          `Gateway activation backup sync warning for ${provider}:`,
          failedSyncs.map((f) => f.reason instanceof Error ? f.reason.message : String(f.reason))
        );
      }
      res.json({ activeGateway: provider });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to activate payment gateway.";
      res.status(400).json({ error: message });
    }
  });
  app.delete("/api/admin/payment-gateways/:provider/credentials", async (req, res) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const provider = String(req.params.provider || "").trim();
      const { store, allGateways, fsPaymentSettings } = await hydrateGatewayStoreFromFirestore(
        authResult.idToken
      );
      const gatewayDef = resolveGatewayDefinition(provider, allGateways);
      if (!gatewayDef) {
        res.status(404).json({ error: "Payment gateway not found." });
        return;
      }
      delete store.credentials[provider];
      delete store.validatedAt[provider];
      const fsActiveId = typeof fsPaymentSettings?.activeGatewayId === "string" ? fsPaymentSettings.activeGatewayId : "";
      const wasActive = store.activeGateway === provider || fsActiveId === provider;
      store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      await writeGatewayStore(store, authResult.user.uid);
      const tasks = [
        firestoreDeleteDoc("payment_gateway_secrets", provider, authResult.idToken),
        syncGatewayDocToFirestore({
          gateway: gatewayDef,
          configured: false,
          validatedAt: "",
          adminUid: authResult.user.uid,
          idToken: authResult.idToken
        })
      ];
      if (wasActive) {
        const defaultDef = getPaymentGateway(DEFAULT_PAYMENT_GATEWAY_ID);
        if (defaultDef) {
          tasks.push(
            syncActiveGatewaySummaryToFirestore({
              gateway: defaultDef,
              adminUid: authResult.user.uid,
              idToken: authResult.idToken
            })
          );
        }
      }
      const syncResults = await Promise.allSettled(tasks);
      const failedSyncs = syncResults.filter(
        (result) => result.status === "rejected"
      );
      if (failedSyncs.length > 0) {
        console.warn(
          `Gateway disconnect backup sync warning for ${provider}:`,
          failedSyncs.map((f) => f.reason instanceof Error ? f.reason.message : String(f.reason))
        );
      }
      res.json({
        disconnected: true,
        id: provider,
        activeGateway: store.activeGateway
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to disconnect payment gateway credentials.";
      res.status(400).json({ error: message });
    }
  });
  async function handleGatewayTest(req, res) {
    try {
      const { authResult, verifiedAdmin } = await resolveGatewayCallerAccess(req);
      const body = req.body;
      const provider = String(body.provider || "").trim() || DEFAULT_PAYMENT_GATEWAY_ID;
      const useSaved = body.useSaved === true;
      if (!verifiedAdmin) {
        const setupState = await getFirstTimeGatewaySetupState();
        if (!setupState.unlocked) {
          sendLockedSetupRejection(res, authResult);
          return;
        }
        if (useSaved) {
          res.status(403).json({ error: "Verified admin access is required to test saved credentials." });
          return;
        }
        if (!isPresetProviderId(provider)) {
          res.status(403).json({ error: "Verified admin access is required for custom payment gateways." });
          return;
        }
      }
      const hydrated = verifiedAdmin ? await hydrateGatewayStoreFromFirestore(authResult.idToken) : null;
      const allGateways = hydrated ? hydrated.allGateways : BUILTIN_GATEWAY_DEFINITIONS;
      const gatewayDef = resolveGatewayDefinition(provider, allGateways);
      if (!gatewayDef) {
        res.status(400).json({ error: "Selected payment gateway configuration is unavailable." });
        return;
      }
      if (useSaved && hydrated) {
        let savedCredentials = hydrated.store.credentials[provider];
        let credentialSource = savedCredentials ? "admin" : "none";
        if (!savedCredentials && provider === "pesajet") {
          const pesajetEnvCreds = getPesajetEnvCredentials();
          if (pesajetEnvCreds) {
            savedCredentials = pesajetEnvCreds;
            credentialSource = "environment";
          }
        }
        if (!savedCredentials && provider === "pesapal") {
          const pesapalState = await getPesapalCredentialState();
          if (pesapalState.credentials) {
            savedCredentials = {
              consumerKey: pesapalState.credentials.consumerKey,
              consumerSecret: pesapalState.credentials.consumerSecret,
              mode: (process.env.PESAPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live"
            };
            credentialSource = pesapalState.source;
          }
        }
        if (!savedCredentials) {
          res.status(400).json({ error: `No saved credentials found for ${gatewayDef.name}. Enter your keys first.` });
          return;
        }
        const probe2 = await probeGatewayCredentials(provider, savedCredentials, gatewayDef);
        res.json({
          valid: true,
          initialSetup: false,
          usedSaved: true,
          latencyMs: probe2.latencyMs,
          credentialSource
        });
        return;
      }
      if (!body.credentials || typeof body.credentials !== "object" || Array.isArray(body.credentials)) {
        res.status(400).json({ error: `Enter your ${gatewayDef.name} credentials to validate.` });
        return;
      }
      const cleanCredentials = normalizeGatewayCredentials(
        body.credentials,
        gatewayDef
      );
      const probe = await probeGatewayCredentials(provider, cleanCredentials, gatewayDef);
      res.json({
        valid: true,
        initialSetup: !verifiedAdmin,
        usedSaved: false,
        latencyMs: probe.latencyMs
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to validate gateway credentials.";
      res.status(400).json({ error: message });
    }
  }
  async function handleGatewaySaveCredentials(req, res) {
    try {
      const { authResult, verifiedAdmin } = await resolveGatewayCallerAccess(req);
      const provider = String(req.params.provider || "").trim() || DEFAULT_PAYMENT_GATEWAY_ID;
      const bodyPayload = req.body;
      const rawCredentials = bodyPayload?.credentials;
      const mergeExistingRequested = bodyPayload?.mergeExisting === true;
      const shouldActivate = bodyPayload?.activate === true;
      if (!rawCredentials || typeof rawCredentials !== "object" || Array.isArray(rawCredentials)) {
        res.status(400).json({ error: "Gateway credentials are required." });
        return;
      }
      if (verifiedAdmin && authResult) {
        const { store, allGateways } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        const gatewayDef2 = resolveGatewayDefinition(provider, allGateways);
        if (!gatewayDef2) {
          res.status(400).json({ error: "Selected payment gateway configuration is unavailable." });
          return;
        }
        const incomingNormalized = normalizeGatewayCredentials(
          rawCredentials,
          gatewayDef2
        );
        let credentials2 = incomingNormalized;
        if (mergeExistingRequested) {
          const existingBase = {
            ...store.credentials[provider] || {}
          };
          if (provider === "pesapal" && (!existingBase.consumerKey || !existingBase.consumerSecret)) {
            const pesapalState = await getPesapalCredentialState();
            if (pesapalState.credentials) {
              existingBase.consumerKey = existingBase.consumerKey || pesapalState.credentials.consumerKey;
              existingBase.consumerSecret = existingBase.consumerSecret || pesapalState.credentials.consumerSecret;
              existingBase.mode = existingBase.mode || ((process.env.PESAPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live");
            }
          }
          const merged = { ...existingBase };
          for (const [key, val] of Object.entries(incomingNormalized)) {
            if (typeof val === "string" && val.trim()) {
              merged[key] = val.trim();
            }
          }
          credentials2 = normalizeGatewayCredentials(merged, gatewayDef2);
        } else if (store.credentials[provider]) {
          for (const field of gatewayDef2.fields) {
            if (field.optional && !credentials2[field.id] && store.credentials[provider]?.[field.id]) {
              credentials2[field.id] = store.credentials[provider][field.id];
            }
          }
        }
        await testGatewayCredentials(provider, credentials2, gatewayDef2);
        const validatedAt = (/* @__PURE__ */ new Date()).toISOString();
        store.credentials[provider] = credentials2;
        store.validatedAt[provider] = validatedAt;
        const autoActivated = provider === DEFAULT_PAYMENT_GATEWAY_ID;
        store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        await writeGatewayStore(store, authResult.user.uid);
        const syncTasks = [
          syncGatewayDocToFirestore({
            gateway: gatewayDef2,
            configured: true,
            validatedAt,
            adminUid: authResult.user.uid,
            idToken: authResult.idToken
          }),
          syncEncryptedSecretToFirestore({
            gatewayId: provider,
            credentials: credentials2,
            adminUid: authResult.user.uid,
            idToken: authResult.idToken
          })
        ];
        if (store.activeGateway === provider) {
          syncTasks.push(
            syncActiveGatewaySummaryToFirestore({
              gateway: gatewayDef2,
              adminUid: authResult.user.uid,
              idToken: authResult.idToken
            })
          );
        }
        const syncResults = await Promise.allSettled(syncTasks);
        const failedSyncs = syncResults.filter(
          (result) => result.status === "rejected"
        );
        let warning;
        if (failedSyncs.length > 0) {
          console.warn(
            `Gateway backup sync warning for ${provider}:`,
            failedSyncs.map((f) => f.reason instanceof Error ? f.reason.message : String(f.reason))
          );
          const isPermissionDenied = failedSyncs.some((f) => {
            const msg = f.reason instanceof Error ? f.reason.message : String(f.reason);
            return msg.includes("403") || msg.includes("PERMISSION_DENIED");
          });
          warning = isPermissionDenied ? "Firestore backup sync was denied by the currently deployed database rules. Publish the updated firestore.rules in Firebase Console to enable cloud backup sync." : "Firestore backup sync could not complete right now. Credentials remain saved and active in the encrypted server vault.";
        }
        res.json({
          saved: true,
          configured: true,
          validatedAt,
          activeGateway: store.activeGateway,
          autoActivated,
          unlocked: false,
          ...warning ? { warning } : {}
        });
        return;
      }
      if (!isPresetProviderId(provider)) {
        const setupState = await getFirstTimeGatewaySetupState();
        if (!setupState.unlocked) {
          sendLockedSetupRejection(res, authResult);
          return;
        }
        res.status(403).json({ error: "Verified admin access is required to configure custom payment gateways." });
        return;
      }
      const gatewayDef = resolveGatewayDefinition(provider, BUILTIN_GATEWAY_DEFINITIONS);
      if (!gatewayDef) {
        res.status(400).json({ error: "Payment gateway configuration is unavailable." });
        return;
      }
      const fastState = await getFirstTimeGatewaySetupState();
      if (!fastState.unlocked) {
        sendLockedSetupRejection(res, authResult);
        return;
      }
      const credentials = normalizeGatewayCredentials(
        rawCredentials,
        gatewayDef
      );
      const lockOutcome = await runWithInitialSetupLock(async () => {
        const currentState = await getFirstTimeGatewaySetupState();
        if (!currentState.unlocked) {
          return { locked: true };
        }
        await testGatewayCredentials(provider, credentials, gatewayDef);
        const validatedAt = (/* @__PURE__ */ new Date()).toISOString();
        currentState.store.credentials[provider] = credentials;
        currentState.store.validatedAt[provider] = validatedAt;
        currentState.store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        await writeGatewayStore(
          currentState.store,
          authResult?.user.uid || "initial-setup"
        );
        return {
          locked: false,
          validatedAt,
          activeGateway: DEFAULT_PAYMENT_GATEWAY_ID
        };
      });
      if (lockOutcome.locked) {
        sendLockedSetupRejection(res, authResult);
        return;
      }
      res.json({
        saved: true,
        configured: true,
        validatedAt: lockOutcome.validatedAt,
        activeGateway: lockOutcome.activeGateway,
        autoActivated: true,
        unlocked: false
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to save gateway credentials.";
      res.status(400).json({ error: message });
    }
  }
  app.post("/api/payments/gateway-setup/test", handleGatewayTest);
  app.put("/api/payments/gateway-setup/:provider/credentials", handleGatewaySaveCredentials);
  app.post("/api/admin/payment-gateways/test", handleGatewayTest);
  app.put("/api/admin/payment-gateways/:provider/credentials", handleGatewaySaveCredentials);
  app.post("/api/payments/initialize", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Please log in with Google or email to start a payment." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Please sign in with Google or email (not guest mode) to start a payment." });
        return;
      }
      const uid = authResult.user.uid;
      const rawUserEmail = (authResult.user.email || "").trim();
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawUserEmail) ? rawUserEmail : "member@wanluomovies.com";
      const displayName = authResult.user.displayName || "Member User";
      let provider = null;
      let credentials = null;
      let storeGateways = [];
      try {
        const store = await readGatewayStore();
        storeGateways = store.gateways;
        if (store.credentials[DEFAULT_PAYMENT_GATEWAY_ID] && store.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID] && resolveGatewayDefinition(DEFAULT_PAYMENT_GATEWAY_ID, store.gateways)) {
          provider = DEFAULT_PAYMENT_GATEWAY_ID;
          credentials = store.credentials[DEFAULT_PAYMENT_GATEWAY_ID];
        }
      } catch {
      }
      if (!provider || !credentials) {
        const pesajetEnvCreds = getPesajetEnvCredentials();
        if (pesajetEnvCreds) {
          provider = DEFAULT_PAYMENT_GATEWAY_ID;
          credentials = pesajetEnvCreds;
        } else {
          provider = null;
          credentials = null;
        }
      }
      if (!provider || !credentials) {
        res.status(503).json({
          error: "PesaJet is not configured on this server. Ask the owner to save PesaJet API keys or set PESAJET_PUBLIC_KEY and PESAJET_SECRET_KEY."
        });
        return;
      }
      const body = req.body;
      const details = resolveGatewayDefinition(provider, storeGateways);
      if (!details) {
        res.status(503).json({ error: "Selected payment gateway is unavailable." });
        return;
      }
      if (details.phoneRequired && !(typeof body.phone === "string" && body.phone.trim())) {
        res.status(400).json({ error: `Enter your mobile money phone number to pay with ${details.name}.` });
        return;
      }
      const origin = resolvePublicOrigin(req);
      const rawSplitToken = typeof body.splitToken === "string" ? body.splitToken.trim() : "";
      const existingSplit = rawSplitToken ? verifySignedSplitPaymentSession(rawSplitToken, uid) : null;
      if (existingSplit && existingSplit.provider !== provider) {
        res.status(400).json({ error: "Active payment gateway changed during split payment." });
        return;
      }
      let planId;
      let currency;
      let totalAmount;
      let requestedTrancheTarget;
      let cleanNote = "";
      let movieId = "";
      let movieTitle = "";
      let resolvedPlanLabel;
      let accessType;
      let durationMinutes;
      if (existingSplit) {
        const remainingAmount = Math.max(
          0,
          Math.round((existingSplit.totalAmount - existingSplit.paidAmount) * 100) / 100
        );
        if (remainingAmount <= 0) {
          res.status(400).json({ error: "This split payment has already been fully paid." });
          return;
        }
        planId = existingSplit.planId;
        currency = existingSplit.currency;
        totalAmount = existingSplit.totalAmount;
        requestedTrancheTarget = Math.min(remainingAmount, existingSplit.maxTrancheAmount);
        cleanNote = existingSplit.note || "";
        movieId = existingSplit.movieId || "";
        movieTitle = existingSplit.movieTitle || "";
        resolvedPlanLabel = existingSplit.planLabel;
        accessType = existingSplit.accessType;
        durationMinutes = existingSplit.durationMinutes;
      } else {
        const rawPlanId = String(body.planId || "").trim();
        const planCatalog = await getLiveUgandaPlanCatalog();
        const isCustomAmount = rawPlanId === "custom-amount";
        const selectedPlan = !isCustomAmount && Object.hasOwn(planCatalog, rawPlanId) ? planCatalog[rawPlanId] : void 0;
        if (!isCustomAmount && !selectedPlan) {
          res.status(400).json({ error: "Invalid payment plan selected." });
          return;
        }
        planId = rawPlanId;
        currency = isCustomAmount ? normalizePaymentCurrency(body.currency) : "UGX";
        if (isCustomAmount) {
          try {
            totalAmount = normalizePaymentAmount(body.customAmount);
          } catch (err) {
            res.status(400).json({
              error: err instanceof Error ? err.message : "Enter a valid positive payment amount."
            });
            return;
          }
        } else {
          totalAmount = selectedPlan.amountUgx;
          accessType = selectedPlan.accessType;
          durationMinutes = selectedPlan.durationMinutes;
        }
        requestedTrancheTarget = totalAmount;
        const rawNote = typeof body.note === "string" ? body.note : typeof body.description === "string" ? body.description : "";
        cleanNote = rawNote.replace(/[\r\n\t]+/g, " ").trim().slice(0, 48);
        const rawMovieId = typeof body.movieId === "string" ? body.movieId.trim() : "";
        movieId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawMovieId) ? rawMovieId : "";
        movieTitle = typeof body.movieTitle === "string" ? body.movieTitle.trim().slice(0, 120) : "";
        if (selectedPlan?.accessType === "per-movie" && !movieId) {
          res.status(400).json({ error: "Select a movie or series to unlock for Per Movie checkout." });
          return;
        }
        resolvedPlanLabel = isCustomAmount ? `${cleanNote || "Custom Payment"} \xB7 ${formatDisplayAmount(totalAmount)} ${currency}`.slice(0, 80) : selectedPlan.accessType === "per-movie" && movieTitle ? `${selectedPlan.title} (${movieTitle.slice(0, 36)}) \xB7 ${totalAmount.toLocaleString()} UGX`.slice(0, 80) : selectedPlan.label;
      }
      const probeResult = await probeAndStartGatewayPayment({
        provider,
        credentials,
        requestedAmount: requestedTrancheTarget,
        currency,
        buildAttempt: (trancheAmount) => {
          const reference = createPesapalMerchantReference(uid, planId, trancheAmount, currency);
          const payerPhone = normalizeSubscriptionPhone(body.phone);
          const orderClaims = {
            version: 1,
            provider,
            uid,
            planId,
            planLabel: resolvedPlanLabel,
            ...accessType ? { accessType } : {},
            ...durationMinutes ? { durationMinutes } : {},
            amountUgx: trancheAmount,
            currency,
            ...movieId ? { movieId } : {},
            ...movieTitle ? { movieTitle } : {},
            ...payerPhone ? { payerPhone } : {},
            reference,
            issuedAt: Date.now()
          };
          const callbackToken = createSignedPaymentOrder(orderClaims);
          const callbackUrl = `${origin}/?payment_gateway=${encodeURIComponent(provider)}&payment_order=${encodeURIComponent(callbackToken)}`;
          const isPartial = existingSplit !== null || trancheAmount < totalAmount;
          const partPrefix = isPartial ? `Part ${existingSplit ? existingSplit.completedPaymentIds.length + 1 : 1}: ` : "";
          const gatewayDescription = planId === "custom-amount" ? cleanNote ? `${partPrefix}wanluomovies: ${cleanNote}` : `${partPrefix}wanluomovies payment (${formatDisplayAmount(trancheAmount)} ${currency})` : `${partPrefix}${resolvedPlanLabel}`;
          return {
            context: { orderClaims },
            input: {
              provider,
              gateway: details,
              credentials,
              amountUgx: trancheAmount,
              currency,
              description: gatewayDescription.slice(0, 100),
              email,
              displayName,
              customerId: uid,
              phone: typeof body.phone === "string" ? body.phone : void 0,
              network: body.network === "airtel" || details.id === "airtel" ? "airtel" : body.network === "mtn" ? "mtn" : void 0,
              reference,
              callbackUrl,
              ipnUrl: provider === "pesajet" ? `${origin}/api/pesajet/webhook` : `${origin}/api/pesapal/ipn`
            }
          };
        }
      });
      const orderToken = createSignedPaymentOrder({
        ...probeResult.context.orderClaims,
        providerReference: probeResult.started.providerReference
      });
      const isSplitPayment = Boolean(existingSplit) || probeResult.wasSplit;
      let nextSplitToken = null;
      let splitProgress = null;
      if (isSplitPayment) {
        const effectiveMaxTranche = existingSplit ? Math.min(existingSplit.maxTrancheAmount, probeResult.trancheAmount) : probeResult.maxTrancheAmount ?? probeResult.trancheAmount;
        const paidAmount = existingSplit ? existingSplit.paidAmount : 0;
        const completedPaymentIds = existingSplit ? existingSplit.completedPaymentIds : [];
        const remainingAmount = Math.max(
          0,
          Math.round((totalAmount - paidAmount) * 100) / 100
        );
        const remainingParts = Math.max(
          1,
          Math.ceil(Math.round(remainingAmount * 100) / Math.round(effectiveMaxTranche * 100))
        );
        const currentPart = completedPaymentIds.length + 1;
        const totalParts = completedPaymentIds.length + remainingParts;
        nextSplitToken = createSignedSplitPaymentSession({
          uid,
          provider,
          planId,
          planLabel: resolvedPlanLabel,
          ...accessType ? { accessType } : {},
          ...durationMinutes ? { durationMinutes } : {},
          totalAmount,
          paidAmount,
          maxTrancheAmount: effectiveMaxTranche,
          currency,
          ...cleanNote ? { note: cleanNote } : {},
          ...movieId ? { movieId } : {},
          ...movieTitle ? { movieTitle } : {},
          completedPaymentIds,
          issuedAt: existingSplit?.issuedAt ?? Date.now()
        });
        splitProgress = {
          currentPart,
          totalParts,
          totalAmount,
          paidAmount,
          remainingAmount,
          trancheAmount: probeResult.trancheAmount,
          maxTrancheAmount: effectiveMaxTranche,
          completedPaymentIds
        };
      }
      res.json({
        provider,
        providerName: details.name,
        mode: probeResult.started.mode,
        redirectUrl: probeResult.started.redirectUrl || null,
        providerReference: probeResult.started.providerReference,
        orderToken,
        planId,
        planLabel: resolvedPlanLabel,
        ...accessType ? { accessType } : {},
        ...durationMinutes ? { durationMinutes } : {},
        amountUgx: probeResult.trancheAmount,
        totalAmount,
        currency,
        isSplitPayment,
        splitToken: nextSplitToken,
        splitProgress,
        movieId: movieId || null,
        movieTitle: movieTitle || null
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to start payment.";
      const statusCode = message.includes("not configured") ? 503 : 502;
      console.error(`[payments/initialize] failed (HTTP ${statusCode}): ${message.slice(0, 240)}`);
      res.status(statusCode).json({ error: message });
    }
  });
  app.post("/api/payments/status", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication is required to verify a payment." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Sign in with Google or email to verify a payment." });
        return;
      }
      const body = req.body;
      const token = typeof body?.orderToken === "string" ? body.orderToken : "";
      const order = verifySignedPaymentOrder(token, authResult.user.uid);
      const rawSplitToken = typeof body?.splitToken === "string" ? body.splitToken.trim() : "";
      const splitSession = rawSplitToken ? verifySignedSplitPaymentSession(rawSplitToken, authResult.user.uid) : null;
      if (splitSession && (splitSession.provider !== order.provider || splitSession.planId !== order.planId || normalizePaymentCurrency(splitSession.currency) !== normalizePaymentCurrency(order.currency))) {
        res.status(403).json({ error: "Split payment session does not match this transaction." });
        return;
      }
      const store = await readGatewayStore();
      const gatewayDef = resolveGatewayDefinition(order.provider, store.gateways);
      const rawProviderRef = typeof body.providerReference === "string" && body.providerReference.trim() ? body.providerReference.trim() : "";
      const providerReference = rawProviderRef || order.providerReference || "";
      if (!providerReference || providerReference.length > 256 || providerReference.includes("..") || !/^[a-zA-Z0-9._:-]+$/.test(providerReference)) {
        res.status(400).json({ error: "A valid payment reference is required." });
        return;
      }
      if (order.providerReference && providerReference !== order.providerReference) {
        res.status(403).json({ error: "Payment reference does not match this order." });
        return;
      }
      let credentials = store.credentials[order.provider] && store.validatedAt[order.provider] ? store.credentials[order.provider] : void 0;
      if (!credentials && order.provider === "pesajet") {
        credentials = getPesajetEnvCredentials() || void 0;
      }
      if (!credentials && order.provider === "pesapal") {
        const pesapalState = await getPesapalCredentialState();
        if (pesapalState.credentials) {
          credentials = {
            consumerKey: pesapalState.credentials.consumerKey,
            consumerSecret: pesapalState.credentials.consumerSecret,
            mode: (process.env.PESAPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live"
          };
        }
      }
      if (!credentials) {
        res.status(503).json({ error: `${gatewayDef?.name || "Payment gateway"} credentials are unavailable.` });
        return;
      }
      const webhookEvent = order.provider === "pesajet" ? pesajetWebhookEvents.get(providerReference) || pesajetWebhookEvents.get(order.reference) : void 0;
      const webhookCompletedCandidate = webhookEvent && webhookEvent.status === "COMPLETED" ? {
        verified: true,
        status: "COMPLETED",
        amount: webhookEvent.amount,
        currency: webhookEvent.currency,
        reference: webhookEvent.reference,
        alternateReferences: webhookEvent.alternateReferences,
        reason: null
      } : null;
      const webhookFailedCandidate = webhookEvent && webhookEvent.status === "FAILED" ? {
        verified: false,
        status: "FAILED",
        amount: webhookEvent.amount,
        currency: webhookEvent.currency,
        reference: webhookEvent.reference,
        alternateReferences: webhookEvent.alternateReferences,
        reason: webhookEvent.reason || null
      } : null;
      const verifyOrderStatus = (candidate) => !splitSession && order.planId !== "custom-amount" ? isChosenPlanPaymentVerified(order, candidate) : isGatewayPaymentVerified(order, candidate);
      const status = webhookCompletedCandidate && verifyOrderStatus(webhookCompletedCandidate) ? webhookCompletedCandidate : webhookFailedCandidate ? webhookFailedCandidate : await queryGatewayPayment(
        order.provider,
        credentials,
        providerReference,
        gatewayDef,
        order.reference
      );
      const failureReason = status.reason || (status.status === "FAILED" || webhookEvent?.status === "FAILED" ? webhookEvent?.reason || null : null);
      const effectiveStatus = !status.verified && status.status === "PENDING" && webhookEvent?.status === "FAILED" ? "FAILED" : status.status;
      const verified = verifyOrderStatus(status);
      if (verified && !splitSession && order.planId !== "custom-amount" && (status.amount === null || !Number.isFinite(status.amount) || Math.round(status.amount * 100) !== Math.round(order.amountUgx * 100))) {
        console.warn("[payment-verify] Unlocked chosen plan despite amount mismatch:", {
          provider: order.provider,
          planId: order.planId,
          receivedAmount: status.amount,
          expectedAmount: order.amountUgx
        });
      }
      let effectiveReason = failureReason;
      if (!verified && status.verified) {
        const expectedCurrency = normalizePaymentCurrency(order.currency);
        const receivedCurrency = status.currency?.toUpperCase() || null;
        const candidateRefs = [
          ...typeof status.reference === "string" && status.reference.trim() ? [status.reference.trim()] : [],
          ...Array.isArray(status.alternateReferences) ? status.alternateReferences.filter((r) => typeof r === "string" && r.trim()) : []
        ];
        const amountMatch = status.amount !== null && Number.isFinite(status.amount) && Math.round(status.amount * 100) === Math.round(order.amountUgx * 100);
        const currencyMatch = receivedCurrency === expectedCurrency;
        const refMatch = candidateRefs.includes(order.reference) || Boolean(order.providerReference) && candidateRefs.includes(order.providerReference);
        const mismatchParts = [];
        if (!amountMatch) {
          mismatchParts.push(`amount (received ${status.amount ?? "missing"}, expected ${order.amountUgx})`);
        }
        if (!currencyMatch) {
          mismatchParts.push(`currency (received ${receivedCurrency ?? "missing"}, expected ${expectedCurrency})`);
        }
        if (!refMatch) {
          mismatchParts.push("reference mismatch");
        }
        console.warn("[payment-verify] Provider confirmed payment but order check failed:", {
          provider: order.provider,
          planId: order.planId,
          mismatches: mismatchParts
        });
        effectiveReason = mismatchParts.length > 0 ? `Payment was confirmed by the provider, but verification failed due to ${mismatchParts.join(", ")}. Please contact support.` : "Payment was confirmed by the provider, but order verification did not match. Please contact support.";
      }
      const paymentId = `payment-${crypto2.createHash("sha256").update(`${order.provider}:${order.reference}`).digest("hex").slice(0, 40)}`;
      if (verified) {
        const replayKey = `gateway:${order.provider}:${providerReference}`;
        if (!paymentReplayGuard.claim(replayKey, authResult.user.uid)) {
          res.status(409).json({
            error: "This payment reference has already been claimed by another account."
          });
          return;
        }
      }
      if (splitSession) {
        if (!verified) {
          const remainingAmount2 = Math.max(
            0,
            Math.round((splitSession.totalAmount - splitSession.paidAmount) * 100) / 100
          );
          const remainingParts2 = remainingAmount2 > 0 ? Math.max(
            1,
            Math.ceil(Math.round(remainingAmount2 * 100) / Math.round(splitSession.maxTrancheAmount * 100))
          ) : 0;
          res.json({
            verified: false,
            status: effectiveStatus,
            reason: effectiveReason,
            amount: status.amount,
            requestedAmount: order.amountUgx,
            totalAmount: splitSession.totalAmount,
            currency: status.currency || normalizePaymentCurrency(splitSession.currency),
            planId: null,
            planLabel: null,
            paymentId: null,
            isSplitPayment: true,
            splitComplete: false,
            nextSplitToken: rawSplitToken,
            splitProgress: {
              currentPart: splitSession.completedPaymentIds.length + 1,
              totalParts: splitSession.completedPaymentIds.length + remainingParts2,
              totalAmount: splitSession.totalAmount,
              paidAmount: splitSession.paidAmount,
              remainingAmount: remainingAmount2,
              trancheAmount: order.amountUgx,
              maxTrancheAmount: splitSession.maxTrancheAmount,
              completedPaymentIds: splitSession.completedPaymentIds
            },
            movieId: null,
            movieTitle: null
          });
          return;
        }
        const alreadyRecorded = splitSession.completedPaymentIds.includes(paymentId);
        const trancheAmount = normalizePaymentAmount(order.amountUgx);
        const nextCompleted = alreadyRecorded ? splitSession.completedPaymentIds : [...splitSession.completedPaymentIds, paymentId];
        const nextPaidAmount = alreadyRecorded ? splitSession.paidAmount : Math.min(
          splitSession.totalAmount,
          Math.round((splitSession.paidAmount + trancheAmount) * 100) / 100
        );
        const remainingAmount = Math.max(
          0,
          Math.round((splitSession.totalAmount - nextPaidAmount) * 100) / 100
        );
        const splitComplete = remainingAmount === 0;
        const remainingParts = remainingAmount > 0 ? Math.max(
          1,
          Math.ceil(Math.round(remainingAmount * 100) / Math.round(splitSession.maxTrancheAmount * 100))
        ) : 0;
        const totalParts = nextCompleted.length + remainingParts;
        const nextSplitToken = createSignedSplitPaymentSession({
          uid: splitSession.uid,
          provider: splitSession.provider,
          planId: splitSession.planId,
          planLabel: splitSession.planLabel,
          ...splitSession.accessType ? { accessType: splitSession.accessType } : {},
          ...splitSession.durationMinutes ? { durationMinutes: splitSession.durationMinutes } : {},
          totalAmount: splitSession.totalAmount,
          paidAmount: nextPaidAmount,
          maxTrancheAmount: splitSession.maxTrancheAmount,
          currency: splitSession.currency,
          ...splitSession.note ? { note: splitSession.note } : {},
          ...splitSession.movieId ? { movieId: splitSession.movieId } : {},
          ...splitSession.movieTitle ? { movieTitle: splitSession.movieTitle } : {},
          completedPaymentIds: nextCompleted,
          issuedAt: splitSession.issuedAt
        });
        if (!alreadyRecorded) {
          await creditVerifiedPaymentToWallet({
            paymentId,
            payerUid: authResult.user.uid,
            payerEmail: authResult.user.email || "",
            planId: splitSession.planId,
            planLabel: splitSession.planLabel,
            provider: order.provider,
            grossAmount: trancheAmount,
            currency: status.currency || normalizePaymentCurrency(splitSession.currency),
            isSplitPayment: true
          }).catch((err) => {
            console.error("Wallet split credit failed:", err);
          });
        }
        if (splitComplete) {
          await recordVerifiedAgentSubscription(
            authResult.user.uid,
            splitSession.planId,
            splitSession.planLabel,
            splitSession.accessType,
            splitSession.durationMinutes
          );
        }
        res.json({
          verified: true,
          status: status.status,
          amount: splitComplete ? splitSession.totalAmount : trancheAmount,
          trancheAmount,
          requestedAmount: order.amountUgx,
          totalAmount: splitSession.totalAmount,
          currency: status.currency || normalizePaymentCurrency(splitSession.currency),
          planId: splitSession.planId,
          planLabel: splitSession.planLabel,
          accessType: splitSession.accessType || null,
          durationMinutes: splitSession.durationMinutes ?? null,
          paymentId,
          completedPaymentIds: nextCompleted,
          isSplitPayment: true,
          splitComplete,
          nextSplitToken,
          splitProgress: {
            currentPart: nextCompleted.length,
            totalParts,
            totalAmount: splitSession.totalAmount,
            paidAmount: nextPaidAmount,
            remainingAmount,
            trancheAmount,
            maxTrancheAmount: splitSession.maxTrancheAmount,
            completedPaymentIds: nextCompleted
          },
          movieId: splitSession.movieId || null,
          movieTitle: splitSession.movieTitle || null,
          payerPhone: order.payerPhone || null
        });
        return;
      }
      if (verified) {
        const creditedAmount = status.amount !== null && Number.isFinite(status.amount) && status.amount > 0 ? normalizePaymentAmount(status.amount) : normalizePaymentAmount(order.amountUgx);
        await creditVerifiedPaymentToWallet({
          paymentId,
          payerUid: authResult.user.uid,
          payerEmail: authResult.user.email || "",
          planId: order.planId,
          planLabel: order.planLabel,
          provider: order.provider,
          grossAmount: creditedAmount,
          currency: status.currency || normalizePaymentCurrency(order.currency),
          isSplitPayment: false
        }).catch((err) => {
          console.error("Wallet credit failed:", err);
        });
        await recordVerifiedAgentSubscription(
          authResult.user.uid,
          order.planId,
          order.planLabel,
          order.accessType,
          order.durationMinutes
        );
      }
      res.json({
        verified,
        status: verified ? status.status : effectiveStatus,
        reason: verified ? null : effectiveReason,
        amount: status.amount,
        requestedAmount: order.amountUgx,
        totalAmount: order.amountUgx,
        currency: status.currency || normalizePaymentCurrency(order.currency),
        planId: verified ? order.planId : null,
        planLabel: verified ? order.planLabel : null,
        accessType: verified ? order.accessType || null : null,
        durationMinutes: verified ? order.durationMinutes ?? null : null,
        paymentId: verified ? paymentId : null,
        isSplitPayment: false,
        splitComplete: verified,
        nextSplitToken: null,
        splitProgress: null,
        movieId: verified ? order.movieId || null : null,
        movieTitle: verified ? order.movieTitle || null : null,
        payerPhone: verified ? order.payerPhone || null : null
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to verify payment status.";
      res.status(message.includes("does not belong") || message.includes("does not match") ? 403 : 400).json({ error: message });
    }
  });
  app.get("/api/pesapal/config-status", async (_req, res) => {
    const credentialState = await getPesapalCredentialState();
    const backendUrl = await getLivePaymentBackendUrl();
    const isCustomBackend = !isPesapalHost(backendUrl);
    res.json({
      configured: Boolean(credentialState.credentials) || isCustomBackend,
      env: (process.env.PESAPAL_ENV || "live").toLowerCase(),
      backendUrl,
      isCustomBackend
    });
  });
  app.get("/api/admin/pesapal/credentials", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!await isServerAdmin(authResult.user, authResult.idToken)) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const state = await getPesapalCredentialState();
      res.json({ configured: Boolean(state.credentials), source: state.source });
    } catch {
      res.status(503).json({ error: "Unable to read Pesapal credential status." });
    }
  });
  app.put("/api/admin/pesapal/credentials", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!await isServerAdmin(authResult.user, authResult.idToken)) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const body = req.body;
      const consumerKey = typeof body?.consumerKey === "string" ? body.consumerKey.trim() : "";
      const consumerSecret = typeof body?.consumerSecret === "string" ? body.consumerSecret.trim() : "";
      if (!consumerKey || !consumerSecret || consumerKey.length > 512 || consumerSecret.length > 512) {
        res.status(400).json({ error: "Enter both Pesapal keys (maximum 512 characters each)." });
        return;
      }
      await savePesapalCredentials({ consumerKey, consumerSecret }, authResult.user.uid);
      res.json({ configured: true, source: "admin" });
    } catch {
      res.status(503).json({ error: "Unable to save Pesapal credentials securely." });
    }
  });
  app.post("/api/pesapal/submit-order", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to initiate checkout." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Sign in with Google or email to initiate checkout." });
        return;
      }
      const user = authResult.user;
      const planCatalog = await getLiveUgandaPlanCatalog();
      const reqBody = req.body || {};
      const rawPlanId = String(reqBody.planId ?? "").trim();
      const isCustomAmount = rawPlanId === "custom-amount";
      const selectedPlan = !isCustomAmount && Object.hasOwn(planCatalog, rawPlanId) ? planCatalog[rawPlanId] : void 0;
      const rawPhoneDigits = typeof reqBody.phone === "string" ? reqBody.phone.trim().replace(/\D/g, "").slice(0, 20) : "";
      const cleanPhone = /^256(7\d{8}|39\d{7})$/.test(rawPhoneDigits) ? `0${rawPhoneDigits.slice(3)}` : /^(7\d{8}|39\d{7})$/.test(rawPhoneDigits) ? `0${rawPhoneDigits}` : rawPhoneDigits;
      if (!isCustomAmount && !selectedPlan) {
        res.status(400).json({ error: "Invalid payment plan selected." });
        return;
      }
      const planId = rawPlanId;
      const currency = isCustomAmount ? normalizePaymentCurrency(reqBody.currency) : "UGX";
      let amountValue;
      if (isCustomAmount) {
        try {
          amountValue = normalizePaymentAmount(reqBody.customAmount);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : "Enter a valid positive payment amount."
          });
          return;
        }
      } else {
        amountValue = selectedPlan.amountUgx;
      }
      const rawNote = typeof reqBody.note === "string" ? reqBody.note : typeof reqBody.description === "string" ? reqBody.description : "";
      const cleanNote = rawNote.replace(/[\r\n\t]+/g, " ").trim().slice(0, 48);
      const planLabel = isCustomAmount ? `${cleanNote || "Custom Payment"} \xB7 ${formatDisplayAmount(amountValue)} ${currency}`.slice(0, 80) : selectedPlan.label;
      const origin = resolvePublicOrigin(req);
      const merchantReference = createPesapalMerchantReference(
        user.uid,
        planId,
        amountValue,
        currency
      );
      const callbackUrl = `${origin}/?pesapal_callback=1&plan=${encodeURIComponent(planId)}`;
      const backendUrl = await getLivePaymentBackendUrl();
      if (!isPesapalHost(backendUrl)) {
        const submitEndpoint = backendUrl.endsWith("/submit-order") ? backendUrl : `${backendUrl}/submit-order`;
        const customRes = await fetch(submitEndpoint, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            merchantReference,
            planId,
            planLabel,
            amountUgx: amountValue,
            currency,
            ...cleanNote ? { description: cleanNote } : {},
            userId: user.uid,
            userEmail: user.email,
            ...cleanPhone ? { phone: cleanPhone } : {},
            callbackUrl,
            ipnUrl: `${origin}/api/pesapal/ipn`
          }),
          signal: AbortSignal.timeout(1e4)
        });
        const customData = await customRes.json();
        const trackingId = customData.orderTrackingId || customData.order_tracking_id;
        const redirectUrl = customData.redirectUrl || customData.redirect_url;
        const validRedirect = typeof redirectUrl === "string" && /^https?:\/\//i.test(redirectUrl);
        if (!customRes.ok || !trackingId || !validRedirect) {
          const errMsg = typeof customData.error === "string" ? customData.error : customData.error?.message || customData.message || "Custom payment backend error.";
          res.status(502).json({ error: errMsg });
          return;
        }
        const resolvedMerchantRef = customData.merchantReference || customData.merchant_reference || merchantReference;
        pendingOrders.set(trackingId, {
          orderTrackingId: trackingId,
          merchantReference: resolvedMerchantRef,
          uid: user.uid,
          email: user.email,
          planId,
          planLabel,
          amountUgx: amountValue,
          currency,
          status: "PENDING",
          createdAt: Date.now()
        });
        res.json({
          orderTrackingId: trackingId,
          merchantReference: resolvedMerchantRef,
          redirectUrl,
          planId,
          planLabel,
          amountUgx: amountValue,
          currency
        });
        return;
      }
      const token = await requestPesapalToken(backendUrl);
      const notificationId = await ensureIpnRegistered(token, origin, backendUrl);
      const nameParts = user.displayName.trim().split(/\s+/);
      const firstName = nameParts[0] || "Member";
      const lastName = nameParts.slice(1).join(" ") || "User";
      const orderRes = await fetch(`${backendUrl}/api/Transactions/SubmitOrderRequest`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          id: merchantReference,
          currency,
          amount: amountValue,
          description: `wanluomovies ${planLabel}`.slice(0, 100),
          callback_url: callbackUrl,
          notification_id: notificationId,
          billing_address: {
            email_address: user.email,
            ...cleanPhone ? { phone_number: cleanPhone } : {},
            country_code: "UG",
            first_name: firstName.slice(0, 50),
            middle_name: "",
            last_name: lastName.slice(0, 50),
            line_1: "",
            line_2: "",
            city: "Kampala",
            state: "",
            postal_code: "",
            zip_code: ""
          }
        })
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData.redirect_url || !orderData.order_tracking_id) {
        res.status(502).json({
          error: orderData.error?.message || orderData.message || "Failed to initialize Pesapal order."
        });
        return;
      }
      pendingOrders.set(orderData.order_tracking_id, {
        orderTrackingId: orderData.order_tracking_id,
        merchantReference: orderData.merchant_reference || merchantReference,
        uid: user.uid,
        email: user.email,
        planId,
        planLabel,
        amountUgx: amountValue,
        currency,
        status: "PENDING",
        createdAt: Date.now()
      });
      res.json({
        orderTrackingId: orderData.order_tracking_id,
        merchantReference: orderData.merchant_reference || merchantReference,
        redirectUrl: orderData.redirect_url,
        planId,
        planLabel,
        amountUgx: amountValue,
        currency
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Pesapal checkout error.";
      const status = message.includes("not configured") ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });
  app.get("/api/pesapal/status", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required to verify payment status." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Sign in with Google or email to verify payment status." });
        return;
      }
      const user = authResult.user;
      const orderTrackingId = String(req.query.orderTrackingId || "").trim();
      if (!orderTrackingId || !/^[a-zA-Z0-9\-_]+$/.test(orderTrackingId)) {
        res.status(400).json({ error: "Valid orderTrackingId is required." });
        return;
      }
      const existingOrder = pendingOrders.get(orderTrackingId);
      if (existingOrder && existingOrder.uid !== user.uid) {
        res.status(403).json({ error: "Order does not belong to the signed-in user." });
        return;
      }
      const backendUrl = await getLivePaymentBackendUrl();
      if (!isPesapalHost(backendUrl)) {
        const customBase = backendUrl.replace(/\/submit-order$/, "");
        const customStatusRes = await fetch(
          `${customBase}/status?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
          {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(8e3)
          }
        );
        const customStatusData = await customStatusRes.json();
        if (!customStatusRes.ok) {
          const errMsg = typeof customStatusData.error === "string" ? customStatusData.error : customStatusData.error?.message || "Unable to verify payment backend status.";
          res.status(502).json({ error: errMsg });
          return;
        }
        const merchantReference2 = customStatusData.merchantReference || customStatusData.merchant_reference || existingOrder?.merchantReference || "";
        const recoveredOrder2 = recoverPesapalOrder(merchantReference2, user.uid);
        const planId2 = existingOrder?.planId ?? recoveredOrder2?.planId;
        const expectedAmount2 = existingOrder?.amountUgx ?? recoveredOrder2?.amountUgx;
        const expectedCurrency2 = normalizePaymentCurrency(
          existingOrder?.currency ?? recoveredOrder2?.currency ?? "UGX"
        );
        const amount2 = customStatusData.amount ?? existingOrder?.amountUgx ?? null;
        const currency2 = customStatusData.currency || expectedCurrency2;
        const belongsToUser2 = existingOrder ? existingOrder.uid === user.uid : Boolean(recoveredOrder2);
        const amountMatches = expectedAmount2 !== void 0 && amount2 !== null && Number.isFinite(Number(amount2)) && Math.round(Number(amount2) * 100) === Math.round(expectedAmount2 * 100) && currency2.toUpperCase() === expectedCurrency2;
        const verified2 = Boolean(customStatusData.verified && belongsToUser2 && amountMatches);
        if (verified2) {
          const replayKey = `pesapal:${orderTrackingId}`;
          if (!paymentReplayGuard.claim(replayKey, user.uid)) {
            res.status(409).json({
              error: "This payment transaction has already been claimed by another account."
            });
            return;
          }
        }
        const statusText2 = (customStatusData.status || (verified2 ? "COMPLETED" : "PENDING")).toUpperCase();
        const fallbackTitle2 = planId2 && Object.hasOwn(DEFAULT_PLAN_CATALOG, planId2) && DEFAULT_PLAN_CATALOG[planId2].title || planId2 || "Pass";
        const planLabel2 = planId2 ? existingOrder?.planLabel || (planId2 === "custom-amount" ? `Custom Payment \xB7 ${formatDisplayAmount(expectedAmount2 ?? 0)} ${expectedCurrency2}` : `${fallbackTitle2} \xB7 ${expectedAmount2?.toLocaleString()} ${expectedCurrency2}`) : null;
        if (existingOrder) {
          existingOrder.status = statusText2;
        }
        if (verified2) {
          await recordVerifiedAgentSubscription(user.uid, planId2, planLabel2);
        }
        res.json({
          verified: verified2,
          status: statusText2,
          statusCode: verified2 ? customStatusData.statusCode ?? 1 : 0,
          paymentMethod: customStatusData.paymentMethod || null,
          confirmationCode: customStatusData.confirmationCode || null,
          amount: amount2,
          currency: currency2 || expectedCurrency2,
          planId: verified2 ? planId2 || null : null,
          planLabel: verified2 ? planLabel2 : null
        });
        return;
      }
      const token = await requestPesapalToken(backendUrl);
      const statusRes = await fetch(
        `${backendUrl}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "Content-Type": "application/json"
          }
        }
      );
      const statusData = await statusRes.json();
      if (!statusRes.ok) {
        res.status(502).json({
          error: statusData.error?.message || "Unable to fetch Pesapal transaction status."
        });
        return;
      }
      const desc = (statusData.payment_status_description || "").toUpperCase();
      const merchantReference = statusData.merchant_reference || existingOrder?.merchantReference || "";
      const recoveredOrder = recoverPesapalOrder(merchantReference, user.uid);
      const planId = existingOrder?.planId ?? recoveredOrder?.planId;
      const expectedAmount = existingOrder?.amountUgx ?? recoveredOrder?.amountUgx;
      const expectedCurrency = normalizePaymentCurrency(
        existingOrder?.currency ?? recoveredOrder?.currency ?? "UGX"
      );
      const amount = statusData.amount ?? existingOrder?.amountUgx ?? null;
      const currency = statusData.currency || expectedCurrency;
      const belongsToUser = existingOrder ? existingOrder.uid === user.uid : Boolean(recoveredOrder);
      const paymentCompleted = statusData.status_code === 1 || desc === "COMPLETED";
      const verified = Boolean(
        paymentCompleted && belongsToUser && expectedAmount !== void 0 && amount !== null && Number.isFinite(Number(amount)) && Math.round(Number(amount) * 100) === Math.round(expectedAmount * 100) && currency.toUpperCase() === expectedCurrency
      );
      if (verified) {
        const replayKey = `pesapal:${orderTrackingId}`;
        if (!paymentReplayGuard.claim(replayKey, user.uid)) {
          res.status(409).json({
            error: "This payment transaction has already been claimed by another account."
          });
          return;
        }
      }
      const statusText = desc || (verified ? "COMPLETED" : "PENDING");
      const fallbackTitle = planId && Object.hasOwn(DEFAULT_PLAN_CATALOG, planId) && DEFAULT_PLAN_CATALOG[planId].title || planId || "Pass";
      const planLabel = planId ? existingOrder?.planLabel || (planId === "custom-amount" ? `Custom Payment \xB7 ${formatDisplayAmount(expectedAmount ?? 0)} ${expectedCurrency}` : `${fallbackTitle} \xB7 ${expectedAmount?.toLocaleString()} ${expectedCurrency}`) : null;
      if (existingOrder) {
        existingOrder.status = statusText;
      }
      if (verified) {
        await recordVerifiedAgentSubscription(user.uid, planId, planLabel);
      }
      res.json({
        verified,
        status: statusText,
        statusCode: verified ? statusData.status_code ?? 1 : statusData.status_code ?? 0,
        paymentMethod: statusData.payment_method || null,
        confirmationCode: statusData.confirmation_code || null,
        amount,
        currency: currency || expectedCurrency,
        planId: verified ? planId || null : null,
        planLabel: verified ? planLabel : null
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Status check failed.";
      res.status(500).json({ error: message });
    }
  });
  app.all("/api/pesapal/ipn", async (req, res) => {
    const body = req.body || {};
    const orderTrackingId = String(
      body.OrderTrackingId || req.query.OrderTrackingId || ""
    ).trim();
    const merchantRef = String(
      body.OrderMerchantReference || req.query.OrderMerchantReference || ""
    ).trim();
    const notificationType = String(
      body.OrderNotificationType || req.query.OrderNotificationType || "IPNCHANGE"
    ).trim();
    if (orderTrackingId && /^[a-zA-Z0-9\-_]+$/.test(orderTrackingId)) {
      try {
        const backendUrl = await getLivePaymentBackendUrl();
        if (isPesapalHost(backendUrl)) {
          const token = await requestPesapalToken(backendUrl);
          const statusRes = await fetch(
            `${backendUrl}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
            {
              method: "GET",
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
                "Content-Type": "application/json"
              }
            }
          );
          if (statusRes.ok) {
            const statusData = await statusRes.json();
            const order = pendingOrders.get(orderTrackingId);
            if (order) {
              order.status = statusData.payment_status_description || (statusData.status_code === 1 ? "COMPLETED" : "PENDING");
            }
          }
        }
      } catch {
      }
    }
    res.json({
      orderNotificationType: notificationType,
      orderTrackingId,
      orderMerchantReference: merchantRef,
      status: 200
    });
  });
  const liveTvResolveCache = /* @__PURE__ */ new Map();
  const LIVE_TV_FALLBACKS = {
    "@ubctvuganda": { videoId: "cps8q5tq8n8", channelId: "UCvTflPL_YBQdrHcKFI5xdYg" },
    "@ntvuganda": { videoId: "v_BwtAA7bAQ", channelId: "UCwga1dPCqBddbtq5KYRii2g" },
    "@nbstvuganda": { channelId: "UCMSOrdwslAbPmN4w-Z74iyA" },
    "@babatvuganda": { channelId: "UCilQ77_bUV7m9fFAmyfB9hQ" },
    "@fortportaltv": { channelId: "UCQGRawWMS8jno18GFeQ_LgQ" },
    "@bstvuganda": { channelId: "UCLow3n2YYNrPur6NXfPNlKw" },
    "@urbantvug": { channelId: "UCqJSBnqDztfYU_Jr2Kh3MZg" },
    "@kktvuganda": { channelId: "UC2iJDWidGc4emPOpxY8J1LA" },
    "@dreamtvuganda": { channelId: "UCdYqHXY6ukU5ynQqNfwGnrA" },
    "@alphatvuganda": { channelId: "UCLY-Dm6G8G1C7N2QheFIumA" },
    "@doxatvuganda": { channelId: "UCMdRHgEusVNAyo_1hvSvNWQ" },
    "@channel44tvug": { channelId: "UCkBo_jlEnNb_rNem4MoDCtg" },
    "@salttv": { channelId: "UCcBQ3sD2vzi61eZNTSUMmtQ" },
    "@bukeddetv": { videoId: "yoU_fRqEJxo", channelId: "" },
    "@zeeworldofficial": { channelId: "UC2rGgmxTWI5R1_cgmnyt6rQ" },
    "@starlifeafrica": { channelId: "UCagD2RaFbRSOrnChJzdIO3w" },
    "@espn": { channelId: "UCiWLfSweyRNmLpgEHekhoAg" },
    "@espnfc": { channelId: "UC6c1z7bA__85CIWZ_jpCK-Q" },
    "@natgeo": { channelId: "UCpVm7bg6pXKo1Pr6k5kxG9A" },
    "@natgeoanimals": { channelId: "UCDPk9MG2RexnOMGTD-YnSnA" },
    "@discovery": { channelId: "UCqOoboPm3uhY_YXhvhmL-WA" },
    "@channelstelevision": { channelId: "UCEXGDNclvmg6RW0vipJYsTQ" },
    "@nickelodeon": { channelId: "UC5M_h2S8Ldoc9M6f7B-_m6A" },
    "@cbeebies": { channelId: "UC0fXNmjDoC7ckPyT6qM8Urw" },
    "@channelo": { channelId: "UC84g8KMFQQH-_SgYz31duIg" },
    "@tbn": { channelId: "UCq1BLq3MpYj0-77WKQPu5Cg" },
    "@emmanueltv": { channelId: "UC-YEJTkeSsHXSYEuKcbJLGQ" }
  };
  app.get("/api/live-tv/resolve", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || rawUrl.length > 300) {
      res.status(400).json({ error: "Missing or invalid live TV URL." });
      return;
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: "Invalid URL." });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" || host !== "www.youtube.com" && host !== "youtube.com") {
      res.status(400).json({ error: "Only official YouTube Live channel URLs can be resolved." });
      return;
    }
    const handleMatch = /^\/(@[a-zA-Z0-9._-]+)\/live\/?$/i.exec(parsed.pathname);
    const channelMatch = /^\/channel\/(UC[a-zA-Z0-9_-]+)\/live\/?$/i.exec(parsed.pathname);
    if (!handleMatch && !channelMatch) {
      res.status(400).json({ error: "URL must be a YouTube /@handle/live or /channel/UC.../live endpoint." });
      return;
    }
    const cacheKey = parsed.pathname.toLowerCase();
    const cached = liveTvResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ embedUrl: cached.embedUrl, videoId: cached.videoId, channelId: cached.channelId });
      return;
    }
    const handleKey = handleMatch ? handleMatch[1].toLowerCase() : "";
    const fallback = LIVE_TV_FALLBACKS[handleKey];
    let videoId = null;
    let channelId = channelMatch ? channelMatch[1] : fallback?.channelId || null;
    const ytHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9"
    };
    try {
      const upstream = await fetch(`https://www.youtube.com${parsed.pathname}`, {
        headers: ytHeaders,
        signal: AbortSignal.timeout(5500)
      });
      if (upstream.ok) {
        const html = await upstream.text();
        const canonicalWatchMatch = /<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})"/i.exec(
          html
        );
        const liveDetailsMatch = /"videoDetails":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,600}?"isLive":true/.exec(html);
        const liveRendererMatch = /"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,400}?"isLiveNow":true/.exec(html);
        if (canonicalWatchMatch?.[1]) {
          videoId = canonicalWatchMatch[1];
        } else if (liveDetailsMatch?.[1]) {
          videoId = liveDetailsMatch[1];
        } else if (liveRendererMatch?.[1]) {
          videoId = liveRendererMatch[1];
        }
        const cidMatch = /channel_id=(UC[a-zA-Z0-9_-]+)/.exec(html) || /"externalId":"(UC[a-zA-Z0-9_-]+)"/.exec(html) || /<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)"/.exec(
          html
        ) || /"browseId":"(UC[a-zA-Z0-9_-]+)"/.exec(html);
        if (cidMatch?.[1]) {
          channelId = cidMatch[1];
        }
      }
    } catch {
    }
    if (!channelId && handleMatch?.[1]) {
      try {
        const chPage = await fetch(`https://www.youtube.com/${handleMatch[1]}`, {
          headers: ytHeaders,
          signal: AbortSignal.timeout(4e3)
        });
        if (chPage.ok) {
          const chHtml = await chPage.text();
          const chCid = /"externalId":"(UC[a-zA-Z0-9_-]+)"/.exec(chHtml) || /channel_id=(UC[a-zA-Z0-9_-]+)/.exec(chHtml) || /"browseId":"(UC[a-zA-Z0-9_-]+)"/.exec(chHtml);
          if (chCid?.[1]) {
            channelId = chCid[1];
          }
        }
      } catch {
      }
    }
    if (!videoId && channelId) {
      try {
        const rss = await fetch(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
          { signal: AbortSignal.timeout(3e3) }
        );
        if (rss.ok) {
          const xml = await rss.text();
          const rssVidMatch = /<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/.exec(xml);
          if (rssVidMatch?.[1]) {
            videoId = rssVidMatch[1];
          }
        }
      } catch {
      }
    }
    const resolvedVideoId = videoId || fallback?.videoId || null;
    const embedUrl = resolvedVideoId ? `https://www.youtube.com/embed/${encodeURIComponent(resolvedVideoId)}?autoplay=1&playsinline=1&rel=0` : channelId ? `https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(channelId)}&autoplay=1&playsinline=1` : "";
    if (!embedUrl) {
      res.status(404).json({ error: "Unable to resolve live broadcast stream." });
      return;
    }
    liveTvResolveCache.set(cacheKey, {
      embedUrl,
      videoId: resolvedVideoId,
      channelId,
      expiresAt: Date.now() + 5 * 60 * 1e3
    });
    res.json({ embedUrl, videoId: resolvedVideoId, channelId });
  });
  const mediaDurationCache = /* @__PURE__ */ new Map();
  function parseMp4MvhdDuration(buf) {
    const idx = buf.indexOf("mvhd");
    if (idx === -1 || idx + 24 >= buf.length) return null;
    const version = buf[idx + 4];
    if (version === 0) {
      const timescale = buf.readUInt32BE(idx + 16);
      const duration = buf.readUInt32BE(idx + 20);
      return timescale > 0 && duration > 0 ? duration / timescale : null;
    }
    if (version === 1 && idx + 36 < buf.length) {
      const timescale = buf.readUInt32BE(idx + 24);
      const durHi = buf.readUInt32BE(idx + 28);
      const durLo = buf.readUInt32BE(idx + 32);
      const duration = durHi * 4294967296 + durLo;
      return timescale > 0 && duration > 0 ? duration / timescale : null;
    }
    return null;
  }
  function parseMpegPsScrSeconds(buf, fromEnd) {
    const start = fromEnd ? buf.length - 12 : 0;
    const end = fromEnd ? 0 : buf.length - 12;
    for (let i = start; fromEnd ? i >= end : i <= end; i += fromEnd ? -1 : 1) {
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1 && buf[i + 3] === 186) {
        const b0 = buf[i + 4];
        const b1 = buf[i + 5];
        const b2 = buf[i + 6];
        const b3 = buf[i + 7];
        const b4 = buf[i + 8];
        if ((b0 & 192) === 64) {
          const scr = ((b0 & 56) >>> 3) * 1073741824 + ((b0 & 3) << 28) + (b1 << 20) + ((b2 & 248) << 12) + ((b2 & 3) << 13) + (b3 << 5) + ((b4 & 248) >>> 3);
          return scr / 9e4;
        }
      }
    }
    return null;
  }
  async function resolveGoogleDriveVideoDuration(fileId) {
    const downloadUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
      fileId
    )}&export=download&confirm=t`;
    try {
      const headRes = await fetch(downloadUrl, {
        headers: {
          Range: "bytes=0-131071",
          "User-Agent": "Mozilla/5.0"
        },
        signal: AbortSignal.timeout(5e3)
      });
      if (headRes.ok || headRes.status === 206) {
        const headBuf = Buffer.from(await headRes.arrayBuffer());
        const mvhdHead = parseMp4MvhdDuration(headBuf);
        if (mvhdHead && Number.isFinite(mvhdHead) && mvhdHead > 0) {
          return mvhdHead;
        }
        const cr = headRes.headers.get("content-range") || "";
        const totalSize = Number(cr.split("/")[1] || 0);
        if (Number.isFinite(totalSize) && totalSize > 131072) {
          const startScr = parseMpegPsScrSeconds(headBuf, false);
          if (startScr !== null) {
            const tailStart = Math.max(0, totalSize - 65536);
            const tailRes = await fetch(downloadUrl, {
              headers: {
                Range: `bytes=${tailStart}-${totalSize - 1}`,
                "User-Agent": "Mozilla/5.0"
              },
              signal: AbortSignal.timeout(5e3)
            });
            if (tailRes.ok || tailRes.status === 206) {
              const tailBuf = Buffer.from(await tailRes.arrayBuffer());
              const endScr = parseMpegPsScrSeconds(tailBuf, true);
              if (endScr !== null && endScr > startScr) {
                return endScr - startScr;
              }
            }
          } else {
            const tailStart = Math.max(0, totalSize - 524288);
            const tailRes = await fetch(downloadUrl, {
              headers: {
                Range: `bytes=${tailStart}-${totalSize - 1}`,
                "User-Agent": "Mozilla/5.0"
              },
              signal: AbortSignal.timeout(5e3)
            });
            if (tailRes.ok || tailRes.status === 206) {
              const tailBuf = Buffer.from(await tailRes.arrayBuffer());
              const mvhdTail = parseMp4MvhdDuration(tailBuf);
              if (mvhdTail && Number.isFinite(mvhdTail) && mvhdTail > 0) {
                return mvhdTail;
              }
            }
          }
        }
      }
    } catch {
    }
    try {
      const { stdout } = await execFileAsync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          downloadUrl
        ],
        { timeout: 8e3 }
      );
      const parsed = Number.parseFloat(String(stdout || "").trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    } catch {
    }
    return null;
  }
  app.get("/api/media/duration", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || rawUrl.length > 400) {
      res.status(400).json({ error: "Missing or invalid media URL." });
      return;
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: "Invalid URL." });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:") {
      res.status(400).json({ error: "Only HTTPS media URLs can be resolved." });
      return;
    }
    if (host === "drive.google.com" || host === "drive.usercontent.google.com") {
      const pathMatch = /^\/file\/d\/([a-zA-Z0-9_-]{10,120})/.exec(parsed.pathname);
      const idParam = parsed.searchParams.get("id") || "";
      const fileId = pathMatch?.[1] || (/^[a-zA-Z0-9_-]{10,120}$/.test(idParam) ? idParam : "");
      if (!fileId) {
        res.status(400).json({ error: "URL must reference a specific Google Drive file ID." });
        return;
      }
      const cacheKey = `gdrive:${fileId}`;
      const cached2 = mediaDurationCache.get(cacheKey);
      if (cached2 && cached2.expiresAt > Date.now()) {
        res.json({ durationSeconds: cached2.durationSeconds });
        return;
      }
      const durationSeconds = await resolveGoogleDriveVideoDuration(fileId);
      if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        res.status(404).json({ error: "Duration metadata unavailable for this video." });
        return;
      }
      mediaDurationCache.set(cacheKey, {
        durationSeconds,
        expiresAt: Date.now() + 24 * 60 * 60 * 1e3
      });
      res.json({ durationSeconds });
      return;
    }
    if (host !== "www.youtube.com" && host !== "youtube.com" && host !== "m.youtube.com" && host !== "youtu.be") {
      res.status(400).json({ error: "Only YouTube or Google Drive video URLs can be resolved." });
      return;
    }
    let videoId = null;
    if (host === "youtu.be") {
      const m = /^\/([a-zA-Z0-9_-]{11})\/?$/.exec(parsed.pathname);
      videoId = m?.[1] || null;
    } else if (parsed.pathname === "/watch") {
      const v = parsed.searchParams.get("v") || "";
      if (/^[a-zA-Z0-9_-]{11}$/.test(v)) videoId = v;
    } else {
      const m = /^\/(?:shorts|embed)\/([a-zA-Z0-9_-]{11})\/?$/.exec(parsed.pathname);
      videoId = m?.[1] || null;
    }
    if (!videoId) {
      res.status(400).json({ error: "URL must reference a specific YouTube video ID." });
      return;
    }
    const cached = mediaDurationCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ durationSeconds: cached.durationSeconds });
      return;
    }
    try {
      const upstream = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9"
        },
        signal: AbortSignal.timeout(5500)
      });
      if (!upstream.ok) {
        res.status(404).json({ error: "Unable to fetch video duration." });
        return;
      }
      const html = await upstream.text();
      let durationSeconds = 0;
      const lenMatch = /"lengthSeconds":"(\d+)"/.exec(html);
      if (lenMatch?.[1]) {
        durationSeconds = Number(lenMatch[1]);
      } else {
        const msMatch = /"approxDurationMs":"(\d+)"/.exec(html);
        if (msMatch?.[1]) {
          durationSeconds = Math.round(Number(msMatch[1]) / 1e3);
        }
      }
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        res.status(404).json({ error: "Duration metadata unavailable for this video." });
        return;
      }
      mediaDurationCache.set(videoId, {
        durationSeconds,
        expiresAt: Date.now() + 24 * 60 * 60 * 1e3
      });
      res.json({ durationSeconds });
    } catch {
      res.status(502).json({ error: "Unable to resolve video duration." });
    }
  });
  app.post("/api/admin/resolve-poster", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: "Admin or uploader access is required." });
          return;
        }
      }
      const rawUrl = String(req.body?.url || "").trim();
      if (!rawUrl || rawUrl.length > 1500) {
        res.status(400).json({ error: "Valid external URL is required." });
        return;
      }
      if (isGoogleDriveFolderUrl(rawUrl)) {
        res.status(400).json({
          error: 'This is a Google Drive folder link. Open the poster image file itself, set sharing to "Anyone with the link", and copy the file link.'
        });
        return;
      }
      const driveFileId = extractGoogleDriveFileId(rawUrl);
      if (driveFileId) {
        const driveImage = await fetchGoogleDriveImage(driveFileId, 5500);
        res.json({
          posterUrl: driveImage.canonicalUrl,
          sourceType: "webpage",
          pageTitle: "Google Drive Image"
        });
        return;
      }
      const fetched = await fetchExternalSafe(rawUrl, {
        accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        maxBytes: 512 * 1024,
        timeoutMs: 8500,
        allowTruncateHtml: true
      });
      if (!fetched.ok) {
        res.status(502).json({ error: `External page returned status ${fetched.status}.` });
        return;
      }
      const imageMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (imageMime) {
        res.json({
          posterUrl: fetched.finalUrl,
          sourceType: "image"
        });
        return;
      }
      const isHtml = fetched.contentType.includes("text/html") || fetched.contentType.includes("application/xhtml+xml") || /^\s*(?:<!doctype\s+html|<html|<head|<meta)/i.test(
        fetched.buffer.subarray(0, 512).toString("utf8")
      );
      if (!isHtml) {
        res.status(415).json({ error: "URL did not return a poster image or webpage." });
        return;
      }
      const html = fetched.buffer.toString("utf8");
      const extracted = extractPosterFromHtml(html, fetched.finalUrl);
      if (!extracted.posterUrl) {
        res.status(404).json({ error: "No poster image metadata was found on that webpage." });
        return;
      }
      await assertPublicExternalUrl(extracted.posterUrl);
      res.json({
        posterUrl: extracted.posterUrl,
        sourceType: "webpage",
        ...extracted.pageTitle ? { pageTitle: extracted.pageTitle } : {}
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to resolve poster URL.";
      const status = message.includes("not allowed") || message.includes("Invalid") || message.includes("resolve the host") ? 400 : 502;
      res.status(status).json({ error: message });
    }
  });
  const AGENT_REG_DATA_DIR = process.env.VERCEL ? path2.join("/tmp", "calmaleng-data") : path2.resolve(process.cwd(), ".data");
  const AGENT_REG_FILE = path2.join(AGENT_REG_DATA_DIR, "agent-registrations.json");
  let agentRegWriteChain = Promise.resolve();
  function enqueueAgentRegOp(fn) {
    const next = agentRegWriteChain.then(fn, fn);
    agentRegWriteChain = next.catch(() => void 0);
    return next;
  }
  async function readServerAgentRegistrations() {
    try {
      const raw = await fs2.promises.readFile(AGENT_REG_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => {
        if (!item || typeof item !== "object") return false;
        const rec = item;
        return typeof rec.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) && typeof rec.userId === "string" && rec.userId.length > 0 && typeof rec.fullName === "string" && typeof rec.phone === "string" && typeof rec.location === "string";
      });
    } catch {
      return [];
    }
  }
  async function writeServerAgentRegistrations(records) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${AGENT_REG_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(records, null, 2), "utf8");
    await fs2.promises.rename(tempPath, AGENT_REG_FILE);
  }
  app.get("/api/agent-registrations", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Please sign in with Google or email to view registrations." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      const allRecords = await readServerAgentRegistrations();
      const visible = isAdminCaller ? allRecords : allRecords.filter((rec) => rec.userId === authResult.user.uid);
      const sorted = [...visible].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ registrations: sorted.slice(0, 200) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load agent registrations."
      });
    }
  });
  app.post("/api/agent-registrations", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Please sign in with Google or email to save your registration." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Please sign in with Google or email (not guest mode) to save your registration." });
        return;
      }
      const body = req.body || {};
      const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
      const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 32) : "";
      const location = typeof body.location === "string" ? body.location.trim().slice(0, 120) : "";
      const businessName = typeof body.businessName === "string" ? body.businessName.trim().slice(0, 120) : "";
      const requestedId = typeof body.id === "string" ? body.id.trim() : "";
      if (!fullName) {
        res.status(400).json({ error: "Enter your full name to save your agent registration." });
        return;
      }
      if (phone.length < 7) {
        res.status(400).json({ error: "Enter a valid Uganda mobile number (e.g. 0783018655)." });
        return;
      }
      if (!location) {
        res.status(400).json({ error: "Enter your town or district (e.g. Kampala, Gulu, Lira)." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        const hasAgentSub = await hasActiveAgentSubscriptionOnServer(
          authResult.user.uid,
          authResult.idToken
        );
        if (!hasAgentSub) {
          res.status(403).json({
            error: "Please subscribe to the Agent Pass first before saving your agent registration.",
            code: "AGENT_SUBSCRIPTION_REQUIRED"
          });
          return;
        }
      }
      const requestedStatus = isAdminCaller && (body.status === "pending" || body.status === "approved" || body.status === "rejected") ? body.status : "pending";
      const requestedEmail = isAdminCaller && typeof body.userEmail === "string" ? body.userEmail.trim().slice(0, 200) : authResult.user.email.slice(0, 200);
      const safeId = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedId) ? requestedId : `agent-${Date.now().toString(36)}-${crypto2.randomBytes(3).toString("hex")}`;
      const result = await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const existingIndex = records.findIndex((item) => item.id === safeId);
        const now = Date.now();
        if (existingIndex >= 0) {
          const existing = records[existingIndex];
          if (existing.userId !== authResult.user.uid && !isAdminCaller) {
            return { conflict: true };
          }
          const updated = {
            ...existing,
            userEmail: requestedEmail || existing.userEmail,
            fullName,
            phone,
            location,
            businessName,
            ...isAdminCaller ? { status: requestedStatus } : {},
            updatedAtMs: now
          };
          records[existingIndex] = updated;
          await writeServerAgentRegistrations(records);
          return { conflict: false, record: updated };
        }
        const created = {
          id: safeId,
          userId: authResult.user.uid,
          userEmail: requestedEmail,
          fullName,
          phone,
          location,
          businessName,
          status: requestedStatus,
          createdAtMs: now,
          updatedAtMs: now
        };
        records.unshift(created);
        await writeServerAgentRegistrations(records);
        return { conflict: false, record: created };
      });
      if (result.conflict) {
        res.status(409).json({ error: "Registration ID belongs to another user." });
        return;
      }
      res.status(201).json({ registration: result.record });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save registration right now."
      });
    }
  });
  app.patch("/api/agent-registrations/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const rawId = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "Invalid registration ID." });
        return;
      }
      const body = req.body || {};
      const hasStatus = body.status !== void 0;
      if (hasStatus && body.status !== "pending" && body.status !== "approved" && body.status !== "rejected") {
        res.status(400).json({ error: "Status must be pending, approved, or rejected." });
        return;
      }
      if (body.fullName !== void 0 && (typeof body.fullName !== "string" || !body.fullName.trim())) {
        res.status(400).json({ error: "Full name cannot be empty." });
        return;
      }
      if (body.phone !== void 0 && (typeof body.phone !== "string" || body.phone.trim().length < 7)) {
        res.status(400).json({ error: "Enter a valid Uganda mobile number (minimum 7 characters)." });
        return;
      }
      if (body.location !== void 0 && (typeof body.location !== "string" || !body.location.trim())) {
        res.status(400).json({ error: "Location cannot be empty." });
        return;
      }
      const updated = await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const idx = records.findIndex((item) => item.id === rawId);
        const now = Date.now();
        if (idx < 0) {
          const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
          const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 32) : "";
          const location = typeof body.location === "string" ? body.location.trim().slice(0, 120) : "";
          if (!fullName || phone.length < 7 || !location) {
            return null;
          }
          const created = {
            id: rawId,
            userId: authResult.user.uid,
            userEmail: typeof body.userEmail === "string" ? body.userEmail.trim().slice(0, 200) : authResult.user.email.slice(0, 200),
            fullName,
            phone,
            location,
            businessName: typeof body.businessName === "string" ? body.businessName.trim().slice(0, 120) : "",
            status: body.status === "approved" || body.status === "rejected" ? body.status : "pending",
            createdAtMs: now,
            updatedAtMs: now
          };
          records.unshift(created);
          await writeServerAgentRegistrations(records);
          return created;
        }
        const existing = records[idx];
        records[idx] = {
          ...existing,
          ...typeof body.fullName === "string" ? { fullName: body.fullName.trim().slice(0, 120) } : {},
          ...typeof body.phone === "string" ? { phone: body.phone.trim().slice(0, 32) } : {},
          ...typeof body.location === "string" ? { location: body.location.trim().slice(0, 120) } : {},
          ...typeof body.businessName === "string" ? { businessName: body.businessName.trim().slice(0, 120) } : {},
          ...typeof body.userEmail === "string" ? { userEmail: body.userEmail.trim().slice(0, 200) } : {},
          ...hasStatus ? { status: body.status } : {},
          updatedAtMs: now
        };
        await writeServerAgentRegistrations(records);
        return records[idx];
      });
      if (!updated) {
        res.status(404).json({ error: "Registration not found on server." });
        return;
      }
      res.json({ registration: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update registration."
      });
    }
  });
  app.delete("/api/agent-registrations/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const rawId = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "Invalid registration ID." });
        return;
      }
      await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerAgentRegistrations(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete registration."
      });
    }
  });
  const LIVE_TV_PHONES_FILE = path2.join(AGENT_REG_DATA_DIR, "live-tv-phones.json");
  const LIVE_TV_PHONE_REGEX = /^[0-9+()\- ]{7,32}$/;
  const liveTvPhoneRateLimit = /* @__PURE__ */ new Map();
  let liveTvPhoneQueue = Promise.resolve();
  function enqueueLiveTvPhoneOp(task) {
    const next = liveTvPhoneQueue.then(task, task);
    liveTvPhoneQueue = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  }
  async function readServerLiveTvPhones() {
    try {
      const raw = await fs2.promises.readFile(LIVE_TV_PHONES_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => {
        if (!item || typeof item !== "object") return false;
        const rec = item;
        return typeof rec.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) && typeof rec.phone === "string" && LIVE_TV_PHONE_REGEX.test(rec.phone);
      });
    } catch {
      return [];
    }
  }
  async function writeServerLiveTvPhones(records) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${LIVE_TV_PHONES_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(records.slice(0, 1e3), null, 2), "utf8");
    await fs2.promises.rename(tempPath, LIVE_TV_PHONES_FILE);
  }
  app.get("/api/live-tv-phones", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const records = await readServerLiveTvPhones();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ entries: sorted.slice(0, 500) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load Live TV phone numbers."
      });
    }
  });
  app.post("/api/live-tv-phones", async (req, res) => {
    try {
      const ipKey = String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 64);
      const now = Date.now();
      const bucket = liveTvPhoneRateLimit.get(ipKey);
      if (bucket && now < bucket.resetAt) {
        if (bucket.count >= 25) {
          res.status(429).json({ error: "Too many requests. Please try again in a minute." });
          return;
        }
        bucket.count += 1;
      } else {
        liveTvPhoneRateLimit.set(ipKey, { count: 1, resetAt: now + 6e4 });
        if (liveTvPhoneRateLimit.size > 1e3) {
          for (const [k, v] of liveTvPhoneRateLimit) {
            if (now >= v.resetAt) liveTvPhoneRateLimit.delete(k);
          }
        }
      }
      const body = req.body || {};
      const phone = typeof body.phone === "string" ? body.phone.trim().replace(/\s+/g, " ").slice(0, 32) : "";
      const digitCount = phone.replace(/\D/g, "").length;
      if (!LIVE_TV_PHONE_REGEX.test(phone) || digitCount < 7 || digitCount > 15) {
        res.status(400).json({ error: "Enter a valid phone number (e.g. 0771 234 567)." });
        return;
      }
      const rawChannelId = typeof body.channelId === "string" ? body.channelId.trim() : "live-tv";
      const channelId = rawChannelId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 128) || "live-tv";
      const channelTitle = typeof body.channelTitle === "string" && body.channelTitle.trim() ? body.channelTitle.trim().slice(0, 120) : "Live TV";
      const requestedId = typeof body.id === "string" ? body.id.trim() : "";
      const id = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedId) ? requestedId : `ltv-${now.toString(36)}-${crypto2.randomBytes(3).toString("hex")}`;
      const authResult = await verifyFirebaseToken(req).catch(() => null);
      const isMember = Boolean(authResult && authResult.user.signInProvider !== "anonymous");
      const userId = isMember && authResult ? authResult.user.uid : "guest";
      const userEmail = isMember && authResult ? authResult.user.email.slice(0, 200) : "";
      const displayName = isMember && authResult ? (authResult.user.displayName || authResult.user.email.split("@")[0] || "Member").trim().slice(0, 120) : "Guest Viewer";
      const created = {
        id,
        userId,
        userEmail,
        displayName,
        phone,
        channelId,
        channelTitle,
        createdAtMs: now
      };
      await enqueueLiveTvPhoneOp(async () => {
        const records = await readServerLiveTvPhones();
        const deduped = records.filter((item) => item.id !== id);
        deduped.unshift(created);
        await writeServerLiveTvPhones(deduped);
      });
      res.status(201).json({ entry: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save phone number right now."
      });
    }
  });
  app.delete("/api/live-tv-phones/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const rawId = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "Invalid entry ID." });
        return;
      }
      await enqueueLiveTvPhoneOp(async () => {
        const records = await readServerLiveTvPhones();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerLiveTvPhones(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete entry."
      });
    }
  });
  const FAILED_PAYMENTS_FILE = path2.join(AGENT_REG_DATA_DIR, "failed-payments.json");
  const MAX_FAILED_PAYMENTS = 500;
  const FAILED_PAYMENT_PHONE_REGEX = /^[0-9+()\- ]{7,32}$/;
  const failedPaymentIpRateLimit = /* @__PURE__ */ new Map();
  const failedPaymentUserRateLimit = /* @__PURE__ */ new Map();
  let failedPaymentQueue = Promise.resolve();
  function enqueueFailedPaymentOp(task) {
    const next = failedPaymentQueue.then(task, task);
    failedPaymentQueue = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  }
  function sanitizePlainText(raw, maxLen) {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
  }
  function checkRateBucket(map, key, maxPerMinute, now) {
    const bucket = map.get(key);
    if (bucket && now < bucket.resetAt) {
      if (bucket.count >= maxPerMinute) return false;
      bucket.count += 1;
      return true;
    }
    map.set(key, { count: 1, resetAt: now + 6e4 });
    if (map.size > 1e3) {
      for (const [k, v] of map) {
        if (now >= v.resetAt) map.delete(k);
      }
    }
    return true;
  }
  async function readServerFailedPayments() {
    try {
      const raw = await fs2.promises.readFile(FAILED_PAYMENTS_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => {
        if (!item || typeof item !== "object") return false;
        const rec = item;
        return typeof rec.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id);
      });
    } catch {
      return [];
    }
  }
  async function writeServerFailedPayments(records) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${FAILED_PAYMENTS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(
      tempPath,
      JSON.stringify(records.slice(0, MAX_FAILED_PAYMENTS), null, 2),
      "utf8"
    );
    await fs2.promises.rename(tempPath, FAILED_PAYMENTS_FILE);
  }
  app.get("/api/failed-payments", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const records = await readServerFailedPayments();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ entries: sorted.slice(0, MAX_FAILED_PAYMENTS) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load failed payments."
      });
    }
  });
  app.post("/api/failed-payments", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (authResult.user.signInProvider === "anonymous") {
        res.status(403).json({ error: "Signed-in account required." });
        return;
      }
      const now = Date.now();
      const ipKey = String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 64);
      if (!checkRateBucket(failedPaymentIpRateLimit, ipKey, 20, now) || !checkRateBucket(failedPaymentUserRateLimit, authResult.user.uid, 15, now)) {
        res.status(429).json({ error: "Too many requests. Please try again in a minute." });
        return;
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawPhone = sanitizePlainText(body.phone, 32);
      const phoneDigits = rawPhone.replace(/\D/g, "").length;
      const phone = rawPhone && FAILED_PAYMENT_PHONE_REGEX.test(rawPhone) && phoneDigits >= 7 && phoneDigits <= 15 ? rawPhone : "";
      const rawPlanId = sanitizePlainText(body.planId, 80);
      const planId = rawPlanId.replace(/[^a-zA-Z0-9_-]/g, "-") || "unknown";
      const planLabel = sanitizePlainText(body.planLabel, 120) || "Subscription Pass";
      const rawAmount = typeof body.amount === "number" ? body.amount : Number(body.amount);
      const amount = Number.isFinite(rawAmount) && rawAmount >= 0 && rawAmount <= 1e8 ? rawAmount : 0;
      const rawCurrency = sanitizePlainText(body.currency, 6).toUpperCase().replace(/[^A-Z]/g, "");
      const currency = rawCurrency.length >= 3 ? rawCurrency : "UGX";
      const stage = body.stage === "split" || body.stage === "verify" ? body.stage : "start";
      const status = sanitizePlainText(body.status, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, "") || "FAILED";
      const reason = sanitizePlainText(body.reason, 280);
      const rawMovieId = sanitizePlainText(body.movieId, 128).replace(/[^a-zA-Z0-9_-]/g, "-");
      const movieTitle = sanitizePlainText(body.movieTitle, 160);
      const reference = sanitizePlainText(body.reference, 128).replace(/[^a-zA-Z0-9_.:-]/g, "");
      const userId = authResult.user.uid;
      const userEmail = authResult.user.email.slice(0, 200);
      const displayName = (authResult.user.displayName || authResult.user.email.split("@")[0] || "Member").trim().slice(0, 120);
      const id = `fpay-${now.toString(36)}-${crypto2.randomBytes(4).toString("hex")}`;
      const created = {
        id,
        userId,
        userEmail,
        displayName,
        phone,
        planId,
        planLabel,
        amount,
        currency,
        stage,
        status,
        reason,
        ...rawMovieId ? { movieId: rawMovieId } : {},
        ...movieTitle ? { movieTitle } : {},
        ...reference ? { reference } : {},
        createdAtMs: now
      };
      const saved = await enqueueFailedPaymentOp(async () => {
        const records = await readServerFailedPayments();
        const dedupeWindowMs = 10 * 6e4;
        if (reference) {
          const existingIdx = records.findIndex(
            (item) => item.userId === userId && item.reference === reference && item.stage === stage && item.status === status && now - (item.createdAtMs || 0) < dedupeWindowMs
          );
          if (existingIdx >= 0) {
            const existing = records[existingIdx];
            const updated = {
              ...existing,
              phone: phone || existing.phone,
              reason: reason || existing.reason,
              createdAtMs: now
            };
            records.splice(existingIdx, 1);
            records.unshift(updated);
            await writeServerFailedPayments(records);
            return updated;
          }
        }
        records.unshift(created);
        await writeServerFailedPayments(records);
        return created;
      });
      res.status(201).json({ entry: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to record failed payment."
      });
    }
  });
  app.delete("/api/failed-payments/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const rawId = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "Invalid entry ID." });
        return;
      }
      await enqueueFailedPaymentOp(async () => {
        const records = await readServerFailedPayments();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerFailedPayments(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete failed payment entry."
      });
    }
  });
  const AGENT_MOVIES_FILE = path2.join(AGENT_REG_DATA_DIR, "agent-movies.json");
  let agentMovieWriteChain = Promise.resolve();
  function enqueueAgentMovieOp(fn) {
    const next = agentMovieWriteChain.then(fn, fn);
    agentMovieWriteChain = next.catch(() => void 0);
    return next;
  }
  function sanitizeServerAgentMediaUrl(raw, maxLen = 1e3) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().slice(0, maxLen);
    if (!trimmed) return "";
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return trimmed;
      }
      return "";
    } catch {
      return "";
    }
  }
  function sanitizeAgentTargets(raw) {
    if (!Array.isArray(raw)) return void 0;
    const valid = raw.filter(
      (val) => val === "home" || val === "nigerian" || val === "action"
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : void 0;
  }
  async function readServerAgentMovies() {
    try {
      const raw = await fs2.promises.readFile(AGENT_MOVIES_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => {
        if (!item || typeof item !== "object") return false;
        const rec = item;
        return typeof rec.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) && typeof rec.title === "string" && rec.title.trim().length > 0 && typeof rec.poster === "string" && rec.poster.trim().length > 0;
      });
    } catch {
      return [];
    }
  }
  async function writeServerAgentMovies(records) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${AGENT_MOVIES_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(records, null, 2), "utf8");
    await fs2.promises.rename(tempPath, AGENT_MOVIES_FILE);
  }
  app.get("/api/agent-movies", async (_req, res) => {
    try {
      const records = await readServerAgentMovies();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ movies: sorted.slice(0, 200) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load agent movies."
      });
    }
  });
  app.post("/api/agent-movies", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to upload on the Agent page." });
        return;
      }
      const body = req.body || {};
      const rawId = typeof body.id === "string" ? body.id.trim() : "";
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "A valid movie ID is required." });
        return;
      }
      const rawTitle = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
      if (!rawTitle) {
        res.status(400).json({ error: "Title is required." });
        return;
      }
      const poster = sanitizeServerAgentMediaUrl(body.poster, 500);
      if (!poster) {
        res.status(400).json({ error: "A valid poster URL (<= 500 chars) is required." });
        return;
      }
      const rawType = body.type;
      const type = rawType === "series" || rawType === "live-tv" || rawType === "music" || rawType === "short" ? rawType : "movie";
      const parsedYear = Number(body.year);
      const year = Number.isFinite(parsedYear) ? Math.min(2100, Math.max(1900, Math.round(parsedYear))) : (/* @__PURE__ */ new Date()).getFullYear();
      const genre = ((typeof body.genre === "string" ? body.genre.trim() : "") || "Nigerian").slice(0, 40);
      const duration = ((typeof body.duration === "string" ? body.duration.trim() : "") || (type === "series" ? "Series" : type === "short" ? "Short" : "Full Movie")).slice(0, 40);
      const rating = ((typeof body.rating === "string" ? body.rating.trim() : "") || "PG-13").slice(0, 20);
      const cast = Array.isArray(body.cast) ? body.cast.filter((entry) => typeof entry === "string").map((entry) => entry.trim().slice(0, 80)).filter(Boolean).slice(0, 20) : [];
      const synopsis = ((typeof body.synopsis === "string" ? body.synopsis.trim() : "") || `${rawTitle} (${year}) \xB7 ${genre}`).slice(0, 1e3);
      const streamUrl = sanitizeServerAgentMediaUrl(body.streamUrl, 1e3);
      const downloadUrl = sanitizeServerAgentMediaUrl(body.downloadUrl, 1e3);
      const episodes = type === "series" && Array.isArray(body.episodes) ? body.episodes.slice(0, 50).map((ep, idx) => {
        const epObj = ep && typeof ep === "object" ? ep : {};
        const epStream = sanitizeServerAgentMediaUrl(epObj.streamUrl, 1e3);
        const epDownload = sanitizeServerAgentMediaUrl(epObj.downloadUrl, 1e3);
        return {
          number: Number.isFinite(Number(epObj.number)) ? Number(epObj.number) : idx + 1,
          title: ((typeof epObj.title === "string" ? epObj.title.trim() : "") || `Episode ${idx + 1}`).slice(0, 120),
          duration: ((typeof epObj.duration === "string" ? epObj.duration.trim() : "") || "45m").slice(0, 40),
          synopsis: (typeof epObj.synopsis === "string" ? epObj.synopsis.trim() : "").slice(0, 500),
          ...epStream ? { streamUrl: epStream } : {},
          ...epDownload ? { downloadUrl: epDownload } : {}
        };
      }) : void 0;
      const rawExclusive = body.agentExclusiveUntilMs;
      const agentExclusiveUntilMs = typeof rawExclusive === "number" && Number.isFinite(rawExclusive) && rawExclusive >= 0 ? Math.round(rawExclusive) : void 0;
      const agentAutoTargets = sanitizeAgentTargets(body.agentAutoTargets);
      const isNew = typeof body.isNew === "boolean" ? body.isNew : void 0;
      const saved = await enqueueAgentMovieOp(async () => {
        const records = await readServerAgentMovies();
        const now = Date.now();
        const idx = records.findIndex((item) => item.id === rawId);
        const existingCreatedAt = idx >= 0 ? records[idx].createdAtMs : now;
        const record = {
          id: rawId,
          title: rawTitle,
          year,
          type,
          genre,
          duration,
          rating,
          poster,
          cast,
          synopsis,
          ...streamUrl ? { streamUrl } : {},
          ...downloadUrl ? { downloadUrl } : {},
          ...episodes && episodes.length > 0 ? { episodes } : {},
          createdAtMs: existingCreatedAt,
          updatedAtMs: now,
          ...typeof agentExclusiveUntilMs === "number" ? { agentExclusiveUntilMs } : {},
          ...agentAutoTargets ? { agentAutoTargets } : {},
          ...typeof isNew === "boolean" ? { isNew } : {}
        };
        if (idx >= 0) {
          records[idx] = record;
        } else {
          records.unshift(record);
        }
        await writeServerAgentMovies(records);
        return record;
      });
      res.status(201).json({ movie: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save agent movie."
      });
    }
  });
  app.delete("/api/agent-movies/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const rawId = String(req.params.id || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: "Invalid movie ID." });
        return;
      }
      await enqueueAgentMovieOp(async () => {
        const records = await readServerAgentMovies();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerAgentMovies(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete agent movie."
      });
    }
  });
  const SITE_PROMOTIONS_FILE = path2.join(AGENT_REG_DATA_DIR, "site-promotions.json");
  let sitePromotionsWriteChain = Promise.resolve();
  function enqueueSitePromotionsOp(fn) {
    const next = sitePromotionsWriteChain.then(fn, fn);
    sitePromotionsWriteChain = next.catch(() => void 0);
    return next;
  }
  function sanitizeServerPromoHttpsUrl(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return "";
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) {
        return parsed.toString().slice(0, 500);
      }
      return "";
    } catch {
      return "";
    }
  }
  function sanitizeServerPromoAds(raw) {
    if (!Array.isArray(raw)) return [];
    const results = [];
    const usedIds = /* @__PURE__ */ new Set();
    for (let i = 0; i < raw.length && results.length < 20; i += 1) {
      const entry = raw[i];
      if (!entry || typeof entry !== "object") continue;
      const rec = entry;
      const title = typeof rec.title === "string" ? rec.title.trim().slice(0, 80) : "";
      const imageUrl = sanitizeServerAgentMediaUrl(rec.imageUrl, 500);
      if (!title || !imageUrl) continue;
      const rawId = typeof rec.id === "string" ? rec.id.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 64) : "";
      let id = rawId || `ad-${i + 1}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
        id = `${id.slice(0, 56)}-${suffix}`;
      }
      usedIds.add(id);
      const rawCatId = typeof rec.catalogItemId === "string" ? rec.catalogItemId.trim() : "";
      const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatId) ? rawCatId : "";
      const linkUrl = catalogItemId ? "" : sanitizeServerPromoHttpsUrl(rec.linkUrl);
      const placement = rec.placement === "between-sections" || rec.placement === "welcome" ? rec.placement : "home-banner";
      results.push({
        id,
        title,
        subtitle: typeof rec.subtitle === "string" ? rec.subtitle.trim().slice(0, 160) : "",
        imageUrl,
        ctaLabel: typeof rec.ctaLabel === "string" ? rec.ctaLabel.trim().slice(0, 24) : "",
        linkUrl,
        catalogItemId,
        placement,
        active: typeof rec.active === "boolean" ? rec.active : true
      });
    }
    return results;
  }
  function sanitizeServerFeaturedSlides(raw) {
    if (!Array.isArray(raw)) return [];
    const results = [];
    const usedIds = /* @__PURE__ */ new Set();
    for (let i = 0; i < raw.length && results.length < 20; i += 1) {
      const entry = raw[i];
      if (!entry || typeof entry !== "object") continue;
      const rec = entry;
      const title = typeof rec.title === "string" ? rec.title.trim().slice(0, 80) : "";
      const posterUrl = sanitizeServerAgentMediaUrl(rec.posterUrl, 500);
      if (!title || !posterUrl) continue;
      const rawId = typeof rec.id === "string" ? rec.id.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 64) : "";
      let id = rawId || `feat-${i + 1}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
        id = `${id.slice(0, 56)}-${suffix}`;
      }
      usedIds.add(id);
      const rawCatId = typeof rec.catalogItemId === "string" ? rec.catalogItemId.trim() : "";
      const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatId) ? rawCatId : "";
      const linkUrl = catalogItemId ? "" : sanitizeServerPromoHttpsUrl(rec.linkUrl);
      results.push({
        id,
        title,
        subtitle: typeof rec.subtitle === "string" ? rec.subtitle.trim().slice(0, 120) : "",
        posterUrl,
        catalogItemId,
        linkUrl,
        active: typeof rec.active === "boolean" ? rec.active : true
      });
    }
    return results;
  }
  async function readServerSitePromotions() {
    try {
      const raw = await fs2.promises.readFile(SITE_PROMOTIONS_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") {
        return { hasSaved: false, promoAds: [], featuredSlides: [], updatedAtMs: 0 };
      }
      return {
        hasSaved: Boolean(parsed.hasSaved),
        promoAds: sanitizeServerPromoAds(parsed.promoAds),
        featuredSlides: sanitizeServerFeaturedSlides(parsed.featuredSlides),
        updatedAtMs: typeof parsed.updatedAtMs === "number" ? parsed.updatedAtMs : 0
      };
    } catch {
      return { hasSaved: false, promoAds: [], featuredSlides: [], updatedAtMs: 0 };
    }
  }
  async function writeServerSitePromotions(state) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${SITE_PROMOTIONS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(state, null, 2), "utf8");
    await fs2.promises.rename(tempPath, SITE_PROMOTIONS_FILE);
  }
  app.get("/api/site-promotions", async (_req, res) => {
    try {
      const state = await readServerSitePromotions();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load site promotions."
      });
    }
  });
  app.put("/api/site-promotions", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to manage ads and featured slides." });
        return;
      }
      const body = req.body || {};
      const promoAds = sanitizeServerPromoAds(body.promoAds);
      const featuredSlides = sanitizeServerFeaturedSlides(body.featuredSlides);
      const saved = await enqueueSitePromotionsOp(async () => {
        const nextState = {
          hasSaved: true,
          promoAds,
          featuredSlides,
          updatedAtMs: Date.now()
        };
        await writeServerSitePromotions(nextState);
        return nextState;
      });
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save site promotions."
      });
    }
  });
  const SITE_LAYOUT_FILE = path2.join(AGENT_REG_DATA_DIR, "site-layout.json");
  let siteLayoutOpChain = Promise.resolve();
  function enqueueSiteLayoutOp(fn) {
    const next = siteLayoutOpChain.then(fn, fn);
    siteLayoutOpChain = next.catch(() => void 0);
    return next;
  }
  function sanitizePosterOrderIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const entry of raw) {
      if (typeof entry !== "string") continue;
      const trimmed = entry.trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= 2e3) break;
    }
    return out;
  }
  function sanitizeServerScrollingContacts(raw) {
    if (!Array.isArray(raw)) return void 0;
    const out = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry;
      const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
      const phone = typeof rec.phone === "string" ? rec.phone.trim().slice(0, 32) : "";
      if (!name || !phone) continue;
      out.push({ name, phone });
      if (out.length >= 10) break;
    }
    return out;
  }
  function sanitizeServerWelcomeAudioUrl(raw) {
    if (typeof raw !== "string") return void 0;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "/audio/off") return "/audio/off";
    if ((trimmed.startsWith("/uploads/") || trimmed.startsWith("/audio/") || trimmed.startsWith("/images/") || trimmed.startsWith("/assets/") || trimmed.startsWith("/src/assets/") || trimmed.startsWith("/api/media/")) && !/\s/.test(trimmed)) {
      return trimmed.slice(0, 500);
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString().slice(0, 500);
      }
    } catch {
    }
    return void 0;
  }
  async function readServerSiteLayout() {
    try {
      const raw = await fs2.promises.readFile(SITE_LAYOUT_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") {
        return { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 };
      }
      return {
        hasSaved: Boolean(parsed.hasSaved),
        posterOrderIds: sanitizePosterOrderIds(parsed.posterOrderIds),
        scrollingContacts: sanitizeServerScrollingContacts(parsed.scrollingContacts),
        showProducerStrip: typeof parsed.showProducerStrip === "boolean" ? parsed.showProducerStrip : void 0,
        welcomeAudioUrl: typeof parsed.welcomeAudioUrl === "string" ? sanitizeServerWelcomeAudioUrl(parsed.welcomeAudioUrl) : void 0,
        updatedAtMs: typeof parsed.updatedAtMs === "number" ? parsed.updatedAtMs : 0
      };
    } catch {
      return { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 };
    }
  }
  async function writeServerSiteLayout(state) {
    await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${SITE_LAYOUT_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs2.promises.writeFile(tempPath, JSON.stringify(state, null, 2), "utf8");
    await fs2.promises.rename(tempPath, SITE_LAYOUT_FILE);
  }
  async function fetchFirestorePosterOrder() {
    if (!firebaseProjectId) return null;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents/settings/appearance`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) return null;
      const docData = await res.json();
      const field = docData.fields?.posterOrderIds;
      if (!field || !("arrayValue" in field)) return null;
      const rawValues = field.arrayValue?.values ?? [];
      const ids = sanitizePosterOrderIds(
        rawValues.map((v) => v?.stringValue).filter((v) => typeof v === "string")
      );
      const parsedUpdateMs = docData.updateTime ? Date.parse(docData.updateTime) : NaN;
      return {
        hasPosterOrder: true,
        posterOrderIds: ids,
        updatedAtMs: Number.isFinite(parsedUpdateMs) ? parsedUpdateMs : 0
      };
    } catch {
      return null;
    }
  }
  app.get("/api/site-layout", async (_req, res) => {
    try {
      const [localState, firestoreOrder] = await Promise.all([
        readServerSiteLayout(),
        fetchFirestorePosterOrder()
      ]);
      if (firestoreOrder?.hasPosterOrder && (!localState.hasSaved || firestoreOrder.updatedAtMs >= localState.updatedAtMs)) {
        res.json({
          ...localState,
          hasSaved: true,
          posterOrderIds: firestoreOrder.posterOrderIds,
          updatedAtMs: Math.max(localState.updatedAtMs, firestoreOrder.updatedAtMs)
        });
        return;
      }
      res.json(localState);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load site layout."
      });
    }
  });
  app.put("/api/site-layout", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to update site layout settings." });
        return;
      }
      const body = req.body || {};
      const saved = await enqueueSiteLayoutOp(async () => {
        const current = await readServerSiteLayout();
        const nextState = {
          hasSaved: true,
          posterOrderIds: "posterOrderIds" in body ? sanitizePosterOrderIds(body.posterOrderIds) : current.posterOrderIds,
          scrollingContacts: "scrollingContacts" in body ? sanitizeServerScrollingContacts(body.scrollingContacts) ?? [] : current.scrollingContacts,
          showProducerStrip: typeof body.showProducerStrip === "boolean" ? body.showProducerStrip : current.showProducerStrip,
          welcomeAudioUrl: "welcomeAudioUrl" in body ? sanitizeServerWelcomeAudioUrl(body.welcomeAudioUrl) ?? "/audio/off" : current.welcomeAudioUrl,
          updatedAtMs: Date.now()
        };
        await writeServerSiteLayout(nextState);
        return nextState;
      });
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save site layout."
      });
    }
  });
  app.get("/robots.txt", (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(`User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${origin}/sitemap.xml
`);
  });
  app.get("/sitemap.xml", (req, res) => {
    const origin = resolvePublicOrigin(req);
    const lastMod = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${lastMod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`
    );
  });
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    const assetLinksPath = path2.join(__dirname, "public", ".well-known", "assetlinks.json");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    if (fs2.existsSync(assetLinksPath)) {
      res.sendFile(assetLinksPath);
      return;
    }
    res.json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.wanluomovies.app",
          sha256_cert_fingerprints: ["REPLACE_WITH_GOOGLE_PLAY_APP_SIGNING_SHA256_FINGERPRINT"]
        }
      }
    ]);
  });
  const VIEWER_STATS_FILE = path2.join(AGENT_REG_DATA_DIR, "viewer-stats.json");
  const ACTIVE_VIEWER_WINDOW_MS = 9e4;
  const MAX_ACTIVE_VIEWERS = 5e3;
  const ALLOWED_VIEWER_PAGES = /* @__PURE__ */ new Set([
    "home",
    "movies",
    "series",
    "live-tv",
    "agent",
    "login"
  ]);
  const ALLOWED_WATCHING_TYPES = /* @__PURE__ */ new Set(["movie", "series", "short", "live-tv"]);
  const activeViewers = /* @__PURE__ */ new Map();
  const lastCountedTitleBySession = /* @__PURE__ */ new Map();
  let currentViewerUtcDate = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const todaySeenSessionIds = /* @__PURE__ */ new Set();
  let persistedViewerStats = {
    totalUniqueViewers: 0,
    totalTitleViews: 0,
    daily: {},
    topTitles: {}
  };
  let viewerStatsLoaded = false;
  let viewerStatsDirty = false;
  let lastViewerFlushMs = 0;
  let viewerFlushChain = Promise.resolve();
  function hashViewerSessionId(sessionId) {
    return crypto2.createHash("sha256").update(sessionId).digest("hex").slice(0, 12);
  }
  function detectViewerDevice(userAgentRaw) {
    const ua = String(userAgentRaw || "").toLowerCase();
    if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(ua)) return "Tablet";
    if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/.test(ua)) return "Mobile";
    return "Desktop";
  }
  async function ensureViewerStatsLoaded() {
    if (viewerStatsLoaded) return;
    viewerStatsLoaded = true;
    try {
      const raw = await fs2.promises.readFile(VIEWER_STATS_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        persistedViewerStats = {
          totalUniqueViewers: Math.max(0, Number(parsed.totalUniqueViewers) || 0),
          totalTitleViews: Math.max(0, Number(parsed.totalTitleViews) || 0),
          daily: parsed.daily && typeof parsed.daily === "object" ? { ...parsed.daily } : {},
          topTitles: parsed.topTitles && typeof parsed.topTitles === "object" ? { ...parsed.topTitles } : {}
        };
      }
    } catch {
    }
  }
  function pruneViewerMemory(nowMs) {
    const utcDate = new Date(nowMs).toISOString().slice(0, 10);
    if (utcDate !== currentViewerUtcDate) {
      currentViewerUtcDate = utcDate;
      todaySeenSessionIds.clear();
    }
    for (const [sid, entry] of activeViewers.entries()) {
      if (nowMs - entry.lastSeenMs > ACTIVE_VIEWER_WINDOW_MS) {
        activeViewers.delete(sid);
        lastCountedTitleBySession.delete(sid);
      }
    }
    const dayKeys = Object.keys(persistedViewerStats.daily).sort();
    while (dayKeys.length > 14) {
      const oldest = dayKeys.shift();
      if (oldest) delete persistedViewerStats.daily[oldest];
    }
    const titleKeys = Object.keys(persistedViewerStats.topTitles);
    if (titleKeys.length > 50) {
      const keep = Object.entries(persistedViewerStats.topTitles).sort(([, a], [, b]) => b.views - a.views || b.lastViewedMs - a.lastViewedMs).slice(0, 50);
      persistedViewerStats.topTitles = Object.fromEntries(keep);
    }
  }
  function scheduleViewerStatsFlush(nowMs, force = false) {
    if (!viewerStatsDirty) return;
    if (!force && nowMs - lastViewerFlushMs < 2e4) return;
    lastViewerFlushMs = nowMs;
    viewerStatsDirty = false;
    const snapshot = JSON.stringify(persistedViewerStats, null, 2);
    viewerFlushChain = viewerFlushChain.then(async () => {
      await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
      const tempPath = `${VIEWER_STATS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs2.promises.writeFile(tempPath, snapshot, "utf8");
      await fs2.promises.rename(tempPath, VIEWER_STATS_FILE);
    }).catch(() => {
      viewerStatsDirty = true;
    });
  }
  app.post("/api/viewers/heartbeat", async (req, res) => {
    try {
      await ensureViewerStatsLoaded();
      const body = req.body || {};
      const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(sessionId)) {
        res.status(400).json({ error: "Invalid viewer session ID." });
        return;
      }
      const nowMs = Date.now();
      pruneViewerMemory(nowMs);
      const rawPage = typeof body.page === "string" ? body.page.trim().toLowerCase() : "home";
      const page = ALLOWED_VIEWER_PAGES.has(rawPage) ? rawPage : "home";
      const watchingIdRaw = typeof body.watchingId === "string" ? body.watchingId.trim() : "";
      const watchingId = /^[a-zA-Z0-9_-]{1,128}$/.test(watchingIdRaw) ? watchingIdRaw : void 0;
      const watchingTitleRaw = typeof body.watchingTitle === "string" ? body.watchingTitle.trim().slice(0, 120) : "";
      const watchingTitle = watchingId && watchingTitleRaw ? watchingTitleRaw : void 0;
      const watchingTypeRaw = typeof body.watchingType === "string" ? body.watchingType.trim().toLowerCase() : "";
      const watchingType = watchingId && ALLOWED_WATCHING_TYPES.has(watchingTypeRaw) ? watchingTypeRaw : void 0;
      let verifiedUser = null;
      const authHeader = String(req.headers.authorization || "");
      if (authHeader.startsWith("Bearer ")) {
        const verified = await verifyFirebaseToken(req).catch(() => null);
        if (verified?.user && verified.user.signInProvider !== "anonymous") {
          verifiedUser = verified.user;
        }
      }
      const existing = activeViewers.get(sessionId);
      if (!existing && activeViewers.size >= MAX_ACTIVE_VIEWERS) {
        res.json({ ok: true });
        return;
      }
      const publicId = existing?.publicId || hashViewerSessionId(sessionId);
      const isGuest = !verifiedUser;
      const displayName = verifiedUser ? (verifiedUser.displayName || verifiedUser.email.split("@")[0] || "Member").slice(0, 80) : `Guest ${publicId.slice(0, 4).toUpperCase()}`;
      const entry = {
        sessionId,
        publicId,
        userId: verifiedUser?.uid,
        userEmail: verifiedUser?.email,
        displayName,
        isGuest,
        page,
        watchingId,
        watchingTitle,
        watchingType,
        device: existing?.device || detectViewerDevice(req.headers["user-agent"]),
        firstSeenMs: existing?.firstSeenMs || nowMs,
        lastSeenMs: nowMs
      };
      activeViewers.set(sessionId, entry);
      const dayBucket = persistedViewerStats.daily[currentViewerUtcDate] || (persistedViewerStats.daily[currentViewerUtcDate] = {
        uniqueSessions: 0,
        titleViews: 0
      });
      if (!todaySeenSessionIds.has(sessionId)) {
        todaySeenSessionIds.add(sessionId);
        dayBucket.uniqueSessions += 1;
        persistedViewerStats.totalUniqueViewers += 1;
        viewerStatsDirty = true;
      }
      const prevTitleId = lastCountedTitleBySession.get(sessionId);
      if (watchingId && watchingTitle && prevTitleId !== watchingId) {
        lastCountedTitleBySession.set(sessionId, watchingId);
        dayBucket.titleViews += 1;
        persistedViewerStats.totalTitleViews += 1;
        const currTitle = persistedViewerStats.topTitles[watchingId];
        persistedViewerStats.topTitles[watchingId] = {
          id: watchingId,
          title: watchingTitle,
          type: watchingType || currTitle?.type || "movie",
          views: (currTitle?.views || 0) + 1,
          lastViewedMs: nowMs
        };
        viewerStatsDirty = true;
      } else if (!watchingId) {
        lastCountedTitleBySession.delete(sessionId);
      }
      scheduleViewerStatsFlush(nowMs);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Unable to record viewer activity." });
    }
  });
  app.post("/api/viewers/leave", (req, res) => {
    try {
      const body = req.body || {};
      const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
      if (/^[a-zA-Z0-9_-]{8,64}$/.test(sessionId)) {
        activeViewers.delete(sessionId);
        lastCountedTitleBySession.delete(sessionId);
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });
  app.get("/api/admin/viewers", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required to view live viewers." });
        return;
      }
      await ensureViewerStatsLoaded();
      const nowMs = Date.now();
      pruneViewerMemory(nowMs);
      scheduleViewerStatsFlush(nowMs, false);
      const liveList = Array.from(activeViewers.values()).sort(
        (a, b) => b.lastSeenMs - a.lastSeenMs
      );
      let liveSignedInCount = 0;
      let liveGuestCount = 0;
      let liveWatchingCount = 0;
      const deviceBreakdown = { mobile: 0, tablet: 0, desktop: 0 };
      for (const viewer of liveList) {
        if (viewer.isGuest) liveGuestCount += 1;
        else liveSignedInCount += 1;
        if (viewer.watchingTitle) liveWatchingCount += 1;
        if (viewer.device === "Mobile") deviceBreakdown.mobile += 1;
        else if (viewer.device === "Tablet") deviceBreakdown.tablet += 1;
        else deviceBreakdown.desktop += 1;
      }
      const todayBucket = persistedViewerStats.daily[currentViewerUtcDate] || {
        uniqueSessions: 0,
        titleViews: 0
      };
      const daily = Object.entries(persistedViewerStats.daily).sort(([a], [b]) => a.localeCompare(b)).slice(-7).map(([date, bucket]) => ({
        date,
        uniqueSessions: bucket.uniqueSessions,
        titleViews: bucket.titleViews
      }));
      const topTitles = Object.values(persistedViewerStats.topTitles).sort((a, b) => b.views - a.views || b.lastViewedMs - a.lastViewedMs).slice(0, 15);
      res.json({
        liveCount: liveList.length,
        liveSignedInCount,
        liveGuestCount,
        liveWatchingCount,
        todayUniqueViewers: todayBucket.uniqueSessions,
        todayTitleViews: todayBucket.titleViews,
        totalUniqueViewers: persistedViewerStats.totalUniqueViewers,
        totalTitleViews: persistedViewerStats.totalTitleViews,
        deviceBreakdown,
        activeViewers: liveList.slice(0, 150).map((viewer) => ({
          id: viewer.publicId,
          displayName: viewer.displayName,
          userEmail: viewer.userEmail,
          isGuest: viewer.isGuest,
          page: viewer.page,
          watchingId: viewer.watchingId,
          watchingTitle: viewer.watchingTitle,
          watchingType: viewer.watchingType,
          device: viewer.device,
          firstSeenMs: viewer.firstSeenMs,
          lastSeenMs: viewer.lastSeenMs
        })),
        topTitles,
        daily,
        updatedAtMs: nowMs
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load viewer statistics."
      });
    }
  });
  const REFERRALS_FILE = path2.join(AGENT_REG_DATA_DIR, "referrals.json");
  const REFERRAL_TARGET_COUNT = 10;
  const REFERRAL_REWARD_UGX = 5e3;
  const MAX_REFERRAL_USERS = 1e4;
  let persistedReferrals = {
    referrers: {},
    codeToUid: {},
    referredByUid: {}
  };
  let referralsLoaded = false;
  let referralsFlushChain = Promise.resolve();
  function makeReferralCode(uid) {
    const hex = crypto2.createHash("sha256").update(`wanluomovies-ref-v1:${uid}`).digest("hex");
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 8; i += 1) {
      const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      out += alphabet[byte % alphabet.length];
    }
    return out;
  }
  function normalizeUgandaPhone(raw) {
    const digits = String(raw || "").replace(/[\s\-()]+/g, "");
    const match = digits.match(/^(?:\+?256|0)?(7\d{8})$/);
    return match ? `0${match[1]}` : null;
  }
  async function ensureReferralsLoaded() {
    if (referralsLoaded) return;
    referralsLoaded = true;
    try {
      const raw = await fs2.promises.readFile(REFERRALS_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        persistedReferrals = {
          referrers: parsed.referrers && typeof parsed.referrers === "object" ? { ...parsed.referrers } : {},
          codeToUid: parsed.codeToUid && typeof parsed.codeToUid === "object" ? { ...parsed.codeToUid } : {},
          referredByUid: parsed.referredByUid && typeof parsed.referredByUid === "object" ? { ...parsed.referredByUid } : {}
        };
      }
    } catch {
    }
  }
  async function persistReferrals() {
    const snapshot = JSON.stringify(persistedReferrals, null, 2);
    const writeTask = referralsFlushChain.then(async () => {
      await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
      const tempPath = `${REFERRALS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs2.promises.writeFile(tempPath, snapshot, "utf8");
      await fs2.promises.rename(tempPath, REFERRALS_FILE);
    });
    referralsFlushChain = writeTask.catch(() => void 0);
    await writeTask;
  }
  function getOrCreateReferrer(user, nowMs) {
    const existing = persistedReferrals.referrers[user.uid];
    const displayName = (user.displayName || user.email.split("@")[0] || "Member").slice(0, 80);
    if (existing) {
      existing.email = user.email || existing.email;
      existing.displayName = displayName || existing.displayName;
      if (!persistedReferrals.codeToUid[existing.code]) {
        persistedReferrals.codeToUid[existing.code] = user.uid;
      }
      if (existing.status === "in_progress" && existing.referredUids.length >= REFERRAL_TARGET_COUNT) {
        existing.status = "eligible";
      }
      return existing;
    }
    let code = makeReferralCode(user.uid);
    let attempts = 0;
    while (persistedReferrals.codeToUid[code] && persistedReferrals.codeToUid[code] !== user.uid) {
      attempts += 1;
      code = makeReferralCode(`${user.uid}:${attempts}`);
    }
    const record = {
      uid: user.uid,
      email: user.email,
      displayName,
      code,
      referredUids: [],
      status: "in_progress",
      claim: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs
    };
    persistedReferrals.referrers[user.uid] = record;
    persistedReferrals.codeToUid[code] = user.uid;
    return record;
  }
  function toClientReferralSummary(record) {
    return {
      code: record.code,
      verifiedCount: record.referredUids.length,
      targetCount: REFERRAL_TARGET_COUNT,
      rewardUgx: REFERRAL_REWARD_UGX,
      status: record.status,
      claim: record.claim
    };
  }
  function toAdminReferralRecord(record) {
    return {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      code: record.code,
      verifiedCount: record.referredUids.length,
      status: record.status,
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs,
      claim: record.claim
    };
  }
  app.get("/api/referrals/me", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === "anonymous") {
        res.status(401).json({ error: "Please sign in to access your referral link." });
        return;
      }
      await ensureReferralsLoaded();
      const nowMs = Date.now();
      const existed = Boolean(persistedReferrals.referrers[authResult.user.uid]);
      if (!existed && Object.keys(persistedReferrals.referrers).length >= MAX_REFERRAL_USERS) {
        res.status(503).json({ error: "Referral program capacity reached." });
        return;
      }
      const record = getOrCreateReferrer(authResult.user, nowMs);
      if (!existed) {
        await persistReferrals();
      }
      res.json(toClientReferralSummary(record));
    } catch {
      res.status(500).json({ error: "Unable to load referral details." });
    }
  });
  app.post("/api/referrals/track", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === "anonymous") {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const body = req.body || {};
      const refCode = typeof body.refCode === "string" ? body.refCode.trim().toUpperCase() : "";
      if (!/^[A-Z0-9]{8}$/.test(refCode)) {
        res.status(400).json({ error: "Invalid referral code." });
        return;
      }
      await ensureReferralsLoaded();
      const referredUid = authResult.user.uid;
      if (persistedReferrals.referredByUid[referredUid]) {
        res.json({ ok: true, credited: false });
        return;
      }
      const ownerUid = persistedReferrals.codeToUid[refCode];
      if (!ownerUid || ownerUid === referredUid) {
        res.json({ ok: true, credited: false });
        return;
      }
      const ownerRecord = persistedReferrals.referrers[ownerUid];
      if (!ownerRecord) {
        res.json({ ok: true, credited: false });
        return;
      }
      if (!ownerRecord.referredUids.includes(referredUid)) {
        ownerRecord.referredUids.push(referredUid);
        ownerRecord.updatedAtMs = Date.now();
        if (ownerRecord.status === "in_progress" && ownerRecord.referredUids.length >= REFERRAL_TARGET_COUNT) {
          ownerRecord.status = "eligible";
        }
        persistedReferrals.referredByUid[referredUid] = ownerUid;
        await persistReferrals();
        res.json({ ok: true, credited: true });
        return;
      }
      res.json({ ok: true, credited: false });
    } catch {
      res.status(500).json({ error: "Unable to record referral." });
    }
  });
  app.post("/api/referrals/claim", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === "anonymous") {
        res.status(401).json({ error: "Please sign in to request a payout." });
        return;
      }
      const body = req.body || {};
      const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 80) : "";
      const phoneNumber = normalizeUgandaPhone(body.phoneNumber);
      if (fullName.length < 2) {
        res.status(400).json({ error: "Enter your full name (at least 2 characters)." });
        return;
      }
      if (!phoneNumber) {
        res.status(400).json({ error: "Enter a valid Uganda Mobile Money number (e.g. 0771234567)." });
        return;
      }
      await ensureReferralsLoaded();
      const record = persistedReferrals.referrers[authResult.user.uid];
      if (!record || record.referredUids.length < REFERRAL_TARGET_COUNT) {
        res.status(400).json({
          error: `You need ${REFERRAL_TARGET_COUNT} verified referrals before requesting ${REFERRAL_REWARD_UGX.toLocaleString()} UGX.`
        });
        return;
      }
      if (record.status === "pending_payout") {
        res.status(409).json({ error: "A payout request is already pending admin review." });
        return;
      }
      if (record.status === "paid") {
        res.status(409).json({ error: "This referral reward has already been marked as paid." });
        return;
      }
      const nowMs = Date.now();
      record.claim = {
        fullName,
        phoneNumber,
        requestedAtMs: nowMs
      };
      record.status = "pending_payout";
      record.updatedAtMs = nowMs;
      await persistReferrals();
      res.json(toClientReferralSummary(record));
    } catch {
      res.status(500).json({ error: "Unable to submit payout request." });
    }
  });
  app.get("/api/admin/referrals", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      await ensureReferralsLoaded();
      const list = Object.values(persistedReferrals.referrers).map(toAdminReferralRecord).sort((a, b) => {
        const priority = (s) => s === "pending_payout" ? 0 : s === "eligible" ? 1 : s === "paid" ? 2 : 3;
        return priority(a.status) - priority(b.status) || b.verifiedCount - a.verifiedCount || b.updatedAtMs - a.updatedAtMs;
      });
      res.json({
        targetCount: REFERRAL_TARGET_COUNT,
        rewardUgx: REFERRAL_REWARD_UGX,
        totalReferrers: list.length,
        totalVerifiedReferrals: Object.keys(persistedReferrals.referredByUid).length,
        pendingPayoutCount: list.filter((r) => r.status === "pending_payout").length,
        paidCount: list.filter((r) => r.status === "paid").length,
        referrals: list
      });
    } catch {
      res.status(500).json({ error: "Unable to load referral payouts." });
    }
  });
  app.post("/api/admin/referrals/:uid/status", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: "Admin access is required." });
        return;
      }
      const targetUid = String(req.params.uid || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        res.status(400).json({ error: "Invalid user ID." });
        return;
      }
      const body = req.body || {};
      const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
      if (nextStatus !== "pending_payout" && nextStatus !== "paid" && nextStatus !== "rejected") {
        res.status(400).json({ error: "Invalid payout status." });
        return;
      }
      const adminNote = typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 200) : "";
      await ensureReferralsLoaded();
      const record = persistedReferrals.referrers[targetUid];
      if (!record || !record.claim) {
        res.status(404).json({ error: "Payout request not found." });
        return;
      }
      const nowMs = Date.now();
      record.status = nextStatus;
      record.claim.reviewedAtMs = nowMs;
      if (adminNote) {
        record.claim.adminNote = adminNote;
      }
      record.updatedAtMs = nowMs;
      await persistReferrals();
      res.json({ record: toAdminReferralRecord(record) });
    } catch {
      res.status(500).json({ error: "Unable to update referral payout status." });
    }
  });
  const WALLET_FILE = path2.join(AGENT_REG_DATA_DIR, "wallet-ledger.json");
  const MAX_WALLET_TRANSACTIONS = 5e3;
  const MAX_WALLET_PAYOUTS = 2e3;
  let persistedWallet = {
    config: {
      referrerCommissionPct: 10,
      agentCommissionPct: 15,
      minPayoutUgx: 5e3,
      updatedAtMs: 0,
      updatedBy: "system"
    },
    transactions: [],
    payouts: []
  };
  let walletLoaded = false;
  let walletFlushChain = Promise.resolve();
  function maskEmailForCommission(email) {
    const clean = (email || "").trim();
    const atIdx = clean.indexOf("@");
    if (atIdx <= 0) return "Subscriber";
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***${domain}`;
  }
  function sanitizeWalletConfig(raw) {
    const refPct = Math.round(Number(raw?.referrerCommissionPct));
    const agentPct = Math.round(Number(raw?.agentCommissionPct));
    const minPayout = Math.round(Number(raw?.minPayoutUgx));
    return {
      referrerCommissionPct: Number.isFinite(refPct) && refPct >= 0 && refPct <= 50 ? refPct : 10,
      agentCommissionPct: Number.isFinite(agentPct) && agentPct >= 0 && agentPct <= 50 ? agentPct : 15,
      minPayoutUgx: Number.isFinite(minPayout) && minPayout >= 500 && minPayout <= 5e5 ? minPayout : 5e3,
      updatedAtMs: typeof raw?.updatedAtMs === "number" ? raw.updatedAtMs : 0,
      updatedBy: typeof raw?.updatedBy === "string" && raw.updatedBy ? raw.updatedBy : "system"
    };
  }
  async function ensureWalletLoaded() {
    if (walletLoaded) return;
    try {
      const raw = await fs2.promises.readFile(WALLET_FILE, "utf8");
      const parsed = JSON.parse(raw);
      persistedWallet = {
        config: sanitizeWalletConfig(parsed?.config),
        transactions: Array.isArray(parsed?.transactions) ? parsed.transactions.slice(-MAX_WALLET_TRANSACTIONS) : [],
        payouts: Array.isArray(parsed?.payouts) ? parsed.payouts.slice(-MAX_WALLET_PAYOUTS) : []
      };
    } catch {
    }
    walletLoaded = true;
  }
  function persistWallet() {
    const writeTask = async () => {
      await fs2.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
      const tmpPath = `${WALLET_FILE}.${process.pid}.${Date.now()}.tmp`;
      const snapshot = JSON.stringify(persistedWallet);
      await fs2.promises.writeFile(tmpPath, snapshot, "utf8");
      await fs2.promises.rename(tmpPath, WALLET_FILE);
    };
    const next = walletFlushChain.then(writeTask, writeTask);
    walletFlushChain = next.catch(() => void 0);
    return next;
  }
  async function isApprovedAgentUid(uid) {
    if (!uid) return false;
    try {
      const regs = await readServerAgentRegistrations();
      return regs.some((rec) => rec.userId === uid && rec.status === "approved");
    } catch {
      return false;
    }
  }
  function computeRecipientBalance(uid) {
    let lifetimeEarnedUgx = 0;
    let pendingPayoutUgx = 0;
    let paidOutUgx = 0;
    for (const tx of persistedWallet.transactions) {
      if (tx.recipientUid === uid && tx.currency.toUpperCase() === "UGX") {
        lifetimeEarnedUgx += tx.commissionAmount;
      }
    }
    for (const p of persistedWallet.payouts) {
      if (p.recipientUid !== uid) continue;
      if (p.status === "pending") pendingPayoutUgx += p.amountUgx;
      if (p.status === "paid") paidOutUgx += p.amountUgx;
    }
    const availableUgx = Math.max(0, Math.round(lifetimeEarnedUgx - pendingPayoutUgx - paidOutUgx));
    return {
      lifetimeEarnedUgx: Math.round(lifetimeEarnedUgx),
      pendingPayoutUgx: Math.round(pendingPayoutUgx),
      paidOutUgx: Math.round(paidOutUgx),
      availableUgx
    };
  }
  async function creditVerifiedPaymentToWallet(params) {
    await Promise.all([ensureWalletLoaded(), ensureReferralsLoaded()]);
    const cleanId = String(params.paymentId || "").trim().slice(0, 128);
    if (!cleanId) return;
    if (persistedWallet.transactions.some((t) => t.paymentId === cleanId)) {
      return;
    }
    const grossAmount = Math.max(0, Math.round(Number(params.grossAmount) * 100) / 100);
    if (grossAmount <= 0) return;
    const referredOwnerUid = persistedReferrals.referredByUid[params.payerUid] || null;
    let recipientUid = null;
    let recipientEmail = null;
    let recipientRole = "none";
    let commissionPct = 0;
    if (referredOwnerUid && referredOwnerUid !== params.payerUid) {
      const refRecord = persistedReferrals.referrers[referredOwnerUid];
      if (refRecord) {
        recipientUid = referredOwnerUid;
        recipientEmail = refRecord.email || null;
        const isAgent = await isApprovedAgentUid(referredOwnerUid);
        recipientRole = isAgent ? "agent" : "referrer";
        commissionPct = isAgent ? persistedWallet.config.agentCommissionPct : persistedWallet.config.referrerCommissionPct;
      }
    }
    const rawCommission = grossAmount * commissionPct / 100;
    const commissionAmount = params.currency.toUpperCase() === "UGX" ? Math.min(grossAmount, Math.max(0, Math.round(rawCommission))) : Math.min(grossAmount, Math.max(0, Math.round(rawCommission * 100) / 100));
    const ownerAmount = Math.max(0, Math.round((grossAmount - commissionAmount) * 100) / 100);
    persistedWallet.transactions.push({
      paymentId: cleanId,
      payerUid: params.payerUid,
      payerEmail: String(params.payerEmail || "").trim().slice(0, 200),
      planId: String(params.planId || "").trim().slice(0, 64),
      planLabel: String(params.planLabel || params.planId || "Subscription").trim().slice(0, 80),
      provider: String(params.provider || "gateway").trim().slice(0, 40),
      grossAmount,
      currency: String(params.currency || "UGX").trim().toUpperCase().slice(0, 10),
      ownerAmount,
      commissionAmount,
      commissionPct,
      recipientUid,
      recipientEmail,
      recipientRole,
      isSplitPayment: Boolean(params.isSplitPayment),
      createdAtMs: Date.now()
    });
    if (persistedWallet.transactions.length > MAX_WALLET_TRANSACTIONS) {
      persistedWallet.transactions = persistedWallet.transactions.slice(-MAX_WALLET_TRANSACTIONS);
    }
    await persistWallet();
  }
  async function buildMemberWalletResponse(uid) {
    const balances = computeRecipientBalance(uid);
    const isAgent = await isApprovedAgentUid(uid);
    const commissionPct = isAgent ? persistedWallet.config.agentCommissionPct : persistedWallet.config.referrerCommissionPct;
    const commissions = persistedWallet.transactions.filter((t) => t.recipientUid === uid).slice().sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 100).map((t) => ({
      paymentId: t.paymentId,
      payerMasked: maskEmailForCommission(t.payerEmail),
      planLabel: t.planLabel,
      grossAmount: t.grossAmount,
      currency: t.currency,
      commissionPct: t.commissionPct,
      commissionAmount: t.commissionAmount,
      role: t.recipientRole,
      createdAtMs: t.createdAtMs
    }));
    const payouts = persistedWallet.payouts.filter((p) => p.recipientUid === uid).slice().sort((a, b) => b.requestedAtMs - a.requestedAtMs).slice(0, 50);
    return {
      ...balances,
      isAgent,
      commissionPct,
      minPayoutUgx: persistedWallet.config.minPayoutUgx,
      commissions,
      payouts
    };
  }
  app.get("/api/wallet/me", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === "anonymous") {
        res.status(401).json({ error: "Please sign in to view your earnings wallet." });
        return;
      }
      await ensureWalletLoaded();
      res.json(await buildMemberWalletResponse(authResult.user.uid));
    } catch {
      res.status(500).json({ error: "Unable to load wallet earnings." });
    }
  });
  app.post("/api/wallet/payout-request", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === "anonymous") {
        res.status(401).json({ error: "Please sign in to request a payout." });
        return;
      }
      await ensureWalletLoaded();
      const body = req.body || {};
      const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 80) : "";
      const phoneNumber = normalizeUgandaPhone(body.phoneNumber);
      const amountUgx = Math.round(Number(body.amountUgx));
      if (fullName.length < 2) {
        res.status(400).json({ error: "Enter your full name (at least 2 characters)." });
        return;
      }
      if (!phoneNumber) {
        res.status(400).json({ error: "Enter a valid Uganda MTN or Airtel phone number." });
        return;
      }
      const balances = computeRecipientBalance(authResult.user.uid);
      if (!Number.isFinite(amountUgx) || amountUgx < persistedWallet.config.minPayoutUgx) {
        res.status(400).json({
          error: `Minimum payout request is ${persistedWallet.config.minPayoutUgx.toLocaleString()} UGX.`
        });
        return;
      }
      if (amountUgx > balances.availableUgx) {
        res.status(400).json({
          error: `Requested amount exceeds your available balance (${balances.availableUgx.toLocaleString()} UGX).`
        });
        return;
      }
      const payoutId = `payout-${crypto2.randomBytes(8).toString("hex")}`;
      persistedWallet.payouts.push({
        id: payoutId,
        recipientUid: authResult.user.uid,
        recipientEmail: authResult.user.email || "",
        recipientName: fullName,
        phoneNumber,
        amountUgx,
        status: "pending",
        reference: "",
        adminNote: "",
        requestedAtMs: Date.now()
      });
      if (persistedWallet.payouts.length > MAX_WALLET_PAYOUTS) {
        persistedWallet.payouts = persistedWallet.payouts.slice(-MAX_WALLET_PAYOUTS);
      }
      await persistWallet();
      res.status(201).json(await buildMemberWalletResponse(authResult.user.uid));
    } catch {
      res.status(500).json({ error: "Unable to submit payout request." });
    }
  });
  app.get("/api/admin/wallet", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can access the app wallet." });
        return;
      }
      await ensureWalletLoaded();
      let grossCollectedUgx = 0;
      let ownerNetUgx = 0;
      let totalCommissionsUgx = 0;
      let pendingPayoutUgx = 0;
      let pendingPayoutCount = 0;
      let commissionsPaidUgx = 0;
      const recipientMap = /* @__PURE__ */ new Map();
      for (const tx of persistedWallet.transactions) {
        if (tx.currency.toUpperCase() === "UGX") {
          grossCollectedUgx += tx.grossAmount;
          ownerNetUgx += tx.ownerAmount;
          totalCommissionsUgx += tx.commissionAmount;
        }
        if (tx.recipientUid && tx.currency.toUpperCase() === "UGX" && tx.commissionAmount > 0) {
          const existing = recipientMap.get(tx.recipientUid) || {
            uid: tx.recipientUid,
            email: tx.recipientEmail || tx.recipientUid,
            role: tx.recipientRole,
            earnedUgx: 0,
            paidUgx: 0,
            pendingUgx: 0
          };
          existing.earnedUgx += tx.commissionAmount;
          if (tx.recipientRole === "agent") existing.role = "agent";
          recipientMap.set(tx.recipientUid, existing);
        }
      }
      for (const p of persistedWallet.payouts) {
        const existing = recipientMap.get(p.recipientUid);
        if (p.status === "pending") {
          pendingPayoutUgx += p.amountUgx;
          pendingPayoutCount += 1;
          if (existing) existing.pendingUgx += p.amountUgx;
        } else if (p.status === "paid") {
          commissionsPaidUgx += p.amountUgx;
          if (existing) existing.paidUgx += p.amountUgx;
        }
      }
      const commissionsOwedUgx = Math.max(0, Math.round(totalCommissionsUgx - commissionsPaidUgx));
      const transactions = persistedWallet.transactions.slice().sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 300);
      const payouts = persistedWallet.payouts.slice().sort((a, b) => {
        const rank = (s) => s === "pending" ? 0 : s === "paid" ? 1 : 2;
        return rank(a.status) - rank(b.status) || b.requestedAtMs - a.requestedAtMs;
      });
      let mtnDisbursementConfigured = false;
      let pesajetDisbursementConfigured = false;
      try {
        const gwStore = await readGatewayStore();
        const mtnCreds = gwStore.credentials.mtn || null;
        mtnDisbursementConfigured = hasMtnDisbursementCredentials(mtnCreds);
        const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
        pesajetDisbursementConfigured = hasPesajetDisbursementCredentials(pesajetCreds);
      } catch {
        mtnDisbursementConfigured = false;
        pesajetDisbursementConfigured = hasPesajetDisbursementCredentials(getPesajetEnvCredentials());
      }
      res.json({
        config: persistedWallet.config,
        mtnDisbursementConfigured,
        pesajetDisbursementConfigured,
        summary: {
          grossCollectedUgx: Math.round(grossCollectedUgx),
          ownerNetUgx: Math.round(ownerNetUgx),
          totalCommissionsUgx: Math.round(totalCommissionsUgx),
          commissionsOwedUgx,
          commissionsPaidUgx: Math.round(commissionsPaidUgx),
          pendingPayoutUgx: Math.round(pendingPayoutUgx),
          pendingPayoutCount,
          availableAppUgx: Math.max(0, Math.round(ownerNetUgx)),
          transactionCount: persistedWallet.transactions.length
        },
        transactions,
        payouts,
        recipients: Array.from(recipientMap.values()).map((r) => ({
          ...r,
          earnedUgx: Math.round(r.earnedUgx),
          paidUgx: Math.round(r.paidUgx),
          pendingUgx: Math.round(r.pendingUgx),
          availableUgx: Math.max(0, Math.round(r.earnedUgx - r.paidUgx - r.pendingUgx))
        }))
      });
    } catch {
      res.status(500).json({ error: "Unable to load admin wallet summary." });
    }
  });
  app.put("/api/admin/wallet/config", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can update commission split settings." });
        return;
      }
      await ensureWalletLoaded();
      const body = req.body || {};
      const refPct = Math.round(Number(body.referrerCommissionPct));
      const agentPct = Math.round(Number(body.agentCommissionPct));
      const minPayoutUgx = Math.round(Number(body.minPayoutUgx));
      if (!Number.isFinite(refPct) || refPct < 0 || refPct > 50) {
        res.status(400).json({ error: "Referrer commission must be between 0% and 50%." });
        return;
      }
      if (!Number.isFinite(agentPct) || agentPct < 0 || agentPct > 50) {
        res.status(400).json({ error: "Agent commission must be between 0% and 50%." });
        return;
      }
      if (!Number.isFinite(minPayoutUgx) || minPayoutUgx < 500 || minPayoutUgx > 5e5) {
        res.status(400).json({ error: "Minimum payout must be between 500 and 500,000 UGX." });
        return;
      }
      persistedWallet.config = {
        referrerCommissionPct: refPct,
        agentCommissionPct: agentPct,
        minPayoutUgx,
        updatedAtMs: Date.now(),
        updatedBy: authResult.user.email || authResult.user.uid
      };
      await persistWallet();
      res.json({ config: persistedWallet.config });
    } catch {
      res.status(500).json({ error: "Unable to save commission settings." });
    }
  });
  app.patch("/api/admin/wallet/payouts/:id", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can review payout requests." });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || "").trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout) {
        res.status(404).json({ error: "Payout request not found." });
        return;
      }
      const body = req.body || {};
      const nextStatus = String(body.status || "").trim();
      if (nextStatus !== "paid" && nextStatus !== "rejected") {
        res.status(400).json({ error: 'Status must be "paid" or "rejected".' });
        return;
      }
      if (payout.status !== "pending" && payout.status !== nextStatus) {
        res.status(409).json({ error: `This payout is already marked ${payout.status}.` });
        return;
      }
      payout.status = nextStatus;
      payout.reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 100) : payout.reference;
      payout.adminNote = typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 200) : payout.adminNote;
      payout.reviewedAtMs = Date.now();
      await persistWallet();
      res.json({ payout });
    } catch {
      res.status(500).json({ error: "Unable to update payout status." });
    }
  });
  app.post("/api/admin/wallet/payouts/:id/mtn-transfer", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can send MTN MoMo payouts." });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || "").trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout) {
        res.status(404).json({ error: "Payout request not found." });
        return;
      }
      if (payout.status !== "pending") {
        res.status(409).json({ error: `This payout is already ${payout.status}.` });
        return;
      }
      if (payout.mtnReferenceId && payout.disbursementStatus === "PENDING") {
        res.status(409).json({
          error: "An MTN MoMo transfer is already pending for this payout. Use Check Status instead."
        });
        return;
      }
      const gwStore = await readGatewayStore();
      const mtnCreds = gwStore.credentials.mtn;
      if (!hasMtnDisbursementCredentials(mtnCreds)) {
        res.status(400).json({
          error: "Add your MTN MoMo Disbursement Subscription Key in Admin Settings \u2192 Payment gateways first."
        });
        return;
      }
      const referenceId = crypto2.randomUUID();
      payout.mtnReferenceId = referenceId;
      payout.disbursementStatus = "PENDING";
      payout.disbursementError = "";
      await persistWallet();
      try {
        await initiateMtnDisbursement(mtnCreds, {
          referenceId,
          phone: payout.phoneNumber,
          amountUgx: payout.amountUgx,
          externalId: payout.id,
          note: `Payout for ${payout.recipientName}`
        });
        res.json({ payout });
      } catch (err) {
        payout.disbursementStatus = "FAILED";
        payout.disbursementError = err instanceof Error ? err.message.slice(0, 220) : "MTN MoMo transfer failed.";
        await persistWallet();
        res.status(502).json({ error: payout.disbursementError, payout });
      }
    } catch {
      res.status(500).json({ error: "Unable to initiate MTN MoMo payout." });
    }
  });
  app.post("/api/admin/wallet/payouts/:id/mtn-status", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can check MTN MoMo payout status." });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || "").trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout || !payout.mtnReferenceId) {
        res.status(404).json({ error: "No MTN MoMo transfer reference found for this payout." });
        return;
      }
      const gwStore = await readGatewayStore();
      const mtnCreds = gwStore.credentials.mtn;
      if (!hasMtnDisbursementCredentials(mtnCreds)) {
        res.status(400).json({ error: "MTN MoMo Disbursement credentials are not configured." });
        return;
      }
      const result = await queryMtnDisbursement(mtnCreds, payout.mtnReferenceId);
      payout.disbursementStatus = result.status;
      if (result.status === "SUCCESSFUL") {
        payout.status = "paid";
        payout.reference = result.financialTransactionId || payout.mtnReferenceId;
        payout.disbursementError = "";
        payout.reviewedAtMs = Date.now();
      } else if (result.status === "FAILED") {
        payout.disbursementError = result.reason || "Transfer failed on MTN MoMo.";
      }
      await persistWallet();
      res.json({ payout, result });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Unable to check MTN MoMo transfer status."
      });
    }
  });
  app.post("/api/admin/wallet/payouts/:id/pesajet-transfer", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can send PesaJet payouts." });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || "").trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout) {
        res.status(404).json({ error: "Payout request not found." });
        return;
      }
      if (payout.status !== "pending") {
        res.status(409).json({ error: `This payout is already ${payout.status}.` });
        return;
      }
      if (payout.pesajetReferenceId && payout.disbursementStatus === "PENDING") {
        res.status(409).json({
          error: "A PesaJet transfer is already pending for this payout. Use Check Status instead."
        });
        return;
      }
      const gwStore = await readGatewayStore();
      const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
      if (!pesajetCreds || !hasPesajetDisbursementCredentials(pesajetCreds)) {
        res.status(400).json({
          error: "Add your PesaJet Public and Secret Keys in Admin Settings \u2192 Payment gateways or server secrets first."
        });
        return;
      }
      const idempotencyRef = `pj-payout-${crypto2.randomUUID()}`;
      payout.pesajetReferenceId = idempotencyRef;
      payout.disbursementStatus = "PENDING";
      payout.disbursementError = "";
      await persistWallet();
      try {
        const started = await initiatePesajetDisbursement(pesajetCreds, {
          referenceId: idempotencyRef,
          phone: payout.phoneNumber,
          amountUgx: payout.amountUgx,
          externalId: payout.id,
          note: `Payout for ${payout.recipientName}`
        });
        payout.pesajetReferenceId = started.referenceId || idempotencyRef;
        await persistWallet();
        res.json({ payout });
      } catch (err) {
        payout.disbursementStatus = "FAILED";
        payout.disbursementError = err instanceof Error ? err.message.slice(0, 220) : "PesaJet transfer failed.";
        await persistWallet();
        res.status(502).json({ error: payout.disbursementError, payout });
      }
    } catch {
      res.status(500).json({ error: "Unable to initiate PesaJet payout." });
    }
  });
  app.post("/api/admin/wallet/payouts/:id/pesajet-status", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can check PesaJet payout status." });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || "").trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout || !payout.pesajetReferenceId) {
        res.status(404).json({ error: "No PesaJet transfer reference found for this payout." });
        return;
      }
      const gwStore = await readGatewayStore();
      const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
      if (!pesajetCreds || !hasPesajetDisbursementCredentials(pesajetCreds)) {
        res.status(400).json({ error: "PesaJet credentials are not configured." });
        return;
      }
      const result = await queryPesajetDisbursement(
        pesajetCreds,
        payout.pesajetReferenceId,
        payout.id
      );
      payout.disbursementStatus = result.status;
      if (result.status === "SUCCESSFUL") {
        payout.status = "paid";
        payout.reference = result.financialTransactionId || payout.pesajetReferenceId;
        payout.disbursementError = "";
        payout.reviewedAtMs = Date.now();
      } else if (result.status === "FAILED") {
        payout.disbursementError = result.reason || "Transfer failed on PesaJet.";
      }
      await persistWallet();
      res.json({ payout, result });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Unable to check PesaJet transfer status."
      });
    }
  });
  app.post("/api/admin/payment-backend/test", async (req, res) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: "Only the root owner can test the payment backend URL." });
        return;
      }
      const body = req.body || {};
      const rawUrl = typeof body.url === "string" ? body.url : "";
      const safeBaseUrl = validatePaymentBackendUrl(rawUrl);
      if (!safeBaseUrl) {
        res.status(400).json({
          error: "Enter a valid public https:// payment backend URL with no embedded credentials or private IP address."
        });
        return;
      }
      const isPesapal = isPesapalHost(safeBaseUrl);
      const startedAt = Date.now();
      const baseWithoutSubmit = safeBaseUrl.replace(/\/submit-order$/, "");
      const probePath = isPesapal ? "/" : "/health";
      const probeUrl = isPesapal ? safeBaseUrl : `${baseWithoutSubmit}/health`;
      let probeRes;
      let resolvedPath = probePath;
      try {
        probeRes = await fetch(probeUrl, {
          method: "GET",
          headers: { Accept: "application/json, text/plain;q=0.8, */*;q=0.5" },
          redirect: "manual",
          signal: AbortSignal.timeout(6e3)
        });
        if (!isPesapal && (probeRes.status === 404 || probeRes.status === 405)) {
          resolvedPath = "/";
          probeRes = await fetch(baseWithoutSubmit, {
            method: "HEAD",
            redirect: "manual",
            signal: AbortSignal.timeout(6e3)
          });
        }
      } catch (err) {
        const message2 = err instanceof Error && err.name === "TimeoutError" ? "Connection timed out after 6 seconds." : "Could not reach that HTTPS host from the app server.";
        res.json({
          ok: false,
          url: safeBaseUrl,
          isPesapal,
          probePath: resolvedPath,
          httpStatus: null,
          latencyMs: Date.now() - startedAt,
          message: message2
        });
        return;
      }
      const latencyMs = Date.now() - startedAt;
      const status = probeRes.status;
      const isRedirect = status >= 300 && status < 400;
      const reachable = status >= 200 && status < 500;
      const message = isPesapal ? reachable ? `Pesapal endpoint is reachable (HTTP ${status}, ${latencyMs} ms).` : `Pesapal returned HTTP ${status}. Check the URL and try again.` : isRedirect ? `Server responded with a redirect (HTTP ${status}). Point directly to the final HTTPS base URL.` : reachable ? status < 300 ? `Custom payment backend responded successfully (HTTP ${status}, ${latencyMs} ms).` : `Host is reachable (HTTP ${status} on ${resolvedPath}, ${latencyMs} ms). Ensure POST /submit-order and GET /status are enabled.` : `Custom payment backend returned HTTP ${status} (${latencyMs} ms).`;
      res.json({
        ok: reachable && !isRedirect,
        url: safeBaseUrl,
        isPesapal,
        probePath: resolvedPath,
        httpStatus: status,
        latencyMs,
        message
      });
    } catch {
      res.status(500).json({ error: "Unable to test payment backend URL." });
    }
  });
  app.get("/api/admin/pesajet/diagnostics", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      let storeCreds = null;
      let activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      try {
        const hydrated = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        storeCreds = hydrated.store.credentials.pesajet || null;
        activeGateway = hydrated.store.activeGateway || DEFAULT_PAYMENT_GATEWAY_ID;
      } catch (hydrateErr) {
        console.warn(
          "[pesajet-diagnostics] Firestore hydration failed, falling back to local store:",
          hydrateErr instanceof Error ? hydrateErr.message : hydrateErr
        );
        try {
          const fallbackStore = await readGatewayStore();
          storeCreds = fallbackStore.credentials.pesajet || null;
          activeGateway = fallbackStore.activeGateway || DEFAULT_PAYMENT_GATEWAY_ID;
        } catch {
          storeCreds = null;
        }
      }
      const safeTrim = (value) => typeof value === "string" ? value.trim() : "";
      const envCreds = getPesajetEnvCredentials();
      const effectiveCreds = storeCreds || envCreds;
      const credentialSource = storeCreds ? "admin" : envCreds ? "environment" : "none";
      const mode = effectiveCreds?.mode === "sandbox" ? "sandbox" : "live";
      const hasPublicKey = Boolean(
        safeTrim(effectiveCreds?.publicKey) || safeTrim(effectiveCreds?.apiKey)
      );
      const hasSecretKey = Boolean(
        safeTrim(effectiveCreds?.secretKey) || safeTrim(effectiveCreds?.apiKey)
      );
      const hasWebhookSecret = Boolean(
        safeTrim(storeCreds?.webhookSecret) || safeTrim(envCreds?.webhookSecret) || safeTrim(process.env.PESAJET_WEBHOOK_SECRET)
      );
      let resolvedBaseUrl = "https://payments.pesajet.com/api/v1";
      let baseUrlError = null;
      try {
        resolvedBaseUrl = getPesajetResolvedBaseUrl(
          mode,
          typeof effectiveCreds?.apiBaseUrl === "string" ? effectiveCreds.apiBaseUrl : void 0
        );
      } catch (err) {
        baseUrlError = err instanceof Error ? err.message : "Invalid PesaJet base URL.";
      }
      let origin = "https://wanluomovies.com";
      try {
        origin = resolvePublicOrigin(req);
      } catch {
        origin = "https://wanluomovies.com";
      }
      const recentWebhooks = pesajetWebhookDiagLog.map((entry) => ({
        receivedAtMs: Number(entry.receivedAtMs) || 0,
        accepted: Boolean(entry.accepted),
        httpStatus: Number(entry.httpStatus) || 0,
        eventType: typeof entry.eventType === "string" ? entry.eventType : "",
        status: typeof entry.status === "string" ? entry.status : "",
        maskedRef: typeof entry.maskedRef === "string" ? entry.maskedRef : "\u2014",
        reason: typeof entry.reason === "string" ? entry.reason : ""
      }));
      res.json({
        activeGateway,
        credentialSource,
        mode,
        hasPublicKey,
        hasSecretKey,
        hasWebhookSecret,
        disbursementReady: hasPesajetDisbursementCredentials(effectiveCreds),
        resolvedBaseUrl,
        baseUrlError,
        webhookUrl: `${origin}/api/pesajet/webhook`,
        cachedEventsCount: pesajetWebhookEvents.size,
        recentWebhooks
      });
    } catch (err) {
      console.error(
        "[pesajet-diagnostics] GET /api/admin/pesajet/diagnostics failed:",
        err instanceof Error ? err.stack || err.message : err
      );
      if (!res.headersSent) {
        res.status(500).json({ error: "Unable to load PesaJet diagnostics." });
      }
    }
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });
  if (withFrontend) {
    const isProd = process.env.NODE_ENV === "production" && fs2.existsSync(path2.join(__dirname, "dist"));
    if (isProd) {
      app.use(express.static(path2.join(__dirname, "dist")));
      app.get("*", (_req, res) => {
        res.sendFile(path2.join(__dirname, "dist", "index.html"));
      });
    } else {
      app.get("/manifest.webmanifest", (_req, res) => {
        res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.json({
          id: "/",
          name: "Wanluomovies \u2014 Nigerians & Action",
          short_name: "Wanluomovies",
          description: "Watch Nigerian movies, action films, series, and live TV with fast mobile streaming and downloads.",
          lang: "en",
          dir: "ltr",
          categories: ["entertainment", "video"],
          prefer_related_applications: false,
          start_url: "/",
          scope: "/",
          display: "standalone",
          display_override: ["standalone", "minimal-ui"],
          background_color: "#f0f5fc",
          theme_color: "#f0f5fc",
          orientation: "any",
          icons: [
            {
              src: "/pwa-192x192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any"
            },
            {
              src: "/pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any"
            },
            {
              src: "/pwa-maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable"
            }
          ],
          shortcuts: [
            {
              name: "Home Catalog",
              short_name: "Home",
              url: "/",
              icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }]
            }
          ]
        });
      });
      app.get("/sw.js", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(
          "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', () => self.registration.unregister().catch(() => undefined));\n"
        );
      });
      process.env.DISABLE_HMR = "true";
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: httpServer ? { server: httpServer } : false,
          forwardConsole: false
        },
        appType: "spa"
      });
      app.use(vite.middlewares);
    }
  }
  app.use((err, req, res, _next) => {
    const errObj = err;
    const statusNum = Number(errObj?.status ?? errObj?.statusCode ?? 0);
    if (errObj?.type === "entity.too.large" || statusNum === 413) {
      res.status(413).json({ error: "Request payload too large." });
      return;
    }
    if (err instanceof SyntaxError && statusNum === 400) {
      res.status(400).json({ error: "Malformed JSON request payload." });
      return;
    }
    const safeMsg = err instanceof Error ? err.message.slice(0, 160) : "Unknown error";
    console.error(`[server] unhandled error on ${req.method} ${req.path}: ${safeMsg}`);
    res.status(500).json({ error: "Internal server error." });
  });
  return app;
}
function resolveListenPort() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--port" && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith("--port=")) {
      const parsed = Number(arg.slice("--port=".length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return Number(process.env.PORT) || 3e3;
}
async function startServer() {
  const httpServer = http.createServer();
  httpServer.requestTimeout = 0;
  httpServer.timeout = 0;
  const app = await createServerApp(true, httpServer);
  httpServer.on("request", app);
  const port = resolveListenPort();
  httpServer.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}
if (process.argv[1] && path2.resolve(process.argv[1]) === __filename) {
  void startServer();
}

// api/index.ts
var appPromise;
async function handler(req, res) {
  try {
    appPromise ??= createServerApp();
    const app = await appPromise;
    app(req, res);
  } catch (err) {
    appPromise = void 0;
    console.error("[api] failed to start Express app:", err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ error: "The API service could not be started." });
    }
  }
}
export {
  handler as default
};
