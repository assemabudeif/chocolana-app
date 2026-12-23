import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-chocolana",
    // Rules are loaded from firebase.json by `firebase emulators:exec` (npm run test:rules).
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "products/active1"), { active: true, nameAr: "x" });
    await setDoc(doc(db, "products/hidden1"), { active: false, nameAr: "y" });
    await setDoc(doc(db, "orders/o1"), { status: "pending" });
    await setDoc(doc(db, "admins/admin1"), { active: true });
  });
});
afterAll(async () => { await env?.cleanup(); });

describe("firestore.rules", () => {
  it("guests read active products only", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, "products/active1")));
    await assertFails(getDoc(doc(db, "products/hidden1")));
  });
  it("guests cannot write products or read/write orders", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, "products/new1"), { active: true }));
    await assertFails(getDoc(doc(db, "orders/o1")));
    await assertFails(setDoc(doc(db, "orders/o2"), { status: "pending" }));
  });
  it("non-admin users get no admin access", async () => {
    const db = env.authenticatedContext("user1").firestore();
    await assertFails(getDoc(doc(db, "orders/o1")));
    await assertFails(setDoc(doc(db, "products/active1"), { active: false }));
  });
  it("active admins can read orders and write products", async () => {
    const db = env.authenticatedContext("admin1").firestore();
    await assertSucceeds(getDoc(doc(db, "orders/o1")));
    await assertSucceeds(setDoc(doc(db, "products/active1"), { active: true, nameAr: "z" }));
  });
});
