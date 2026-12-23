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
    await setDoc(doc(db, "admins/admin2"), { active: false });
    await setDoc(doc(db, "settings/store"), { orderingOpen: true });
    await setDoc(doc(db, "categories/c1"), { active: true });
    await setDoc(doc(db, "users/user1"), { displayName: "Customer" });
    await setDoc(doc(db, "users/user1/addresses/address1"), { street: "Private" });
    await setDoc(doc(db, "users/user1/deletionRequests/current"), { status: "pending" });
    await setDoc(doc(db, "users/user1/favorites/product1"), { productId: "product1" });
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
  it("active admins can read orders and hidden catalog but cannot write directly", async () => {
    const db = env.authenticatedContext("admin1").firestore();
    await assertSucceeds(getDoc(doc(db, "orders/o1")));
    await assertSucceeds(getDoc(doc(db, "products/hidden1")));
    await assertFails(setDoc(doc(db, "products/active1"), { stock: 1000 }));
    await assertFails(setDoc(doc(db, "categories/c1"), { active: false }));
    await assertFails(setDoc(doc(db, "settings/store"), { deliveryCityEn: "Cairo" }));
    await assertFails(setDoc(doc(db, "orders/o1"), { status: "cancelled" }));
    await assertFails(setDoc(doc(db, "orders/new"), { status: "pending" }));
    await assertFails(setDoc(doc(db, "admins/other"), { active: true }));
    await assertFails(setDoc(doc(db, "idempotencyKeys/key"), { orderId: "o1" }));
  });
  it("customer data is server-only for owner, other users, admin and guest", async () => {
    const clients = [env.unauthenticatedContext(), env.authenticatedContext("user1"), env.authenticatedContext("user2"), env.authenticatedContext("admin1")];
    for (const ctx of clients) {
      const db = ctx.firestore();
      for (const path of ["users/user1", "users/user1/addresses/address1", "users/user1/deletionRequests/current", "users/user1/favorites/product1"]) {
        await assertFails(getDoc(doc(db, path)));
        await assertFails(setDoc(doc(db, path), { role: "admin" }));
      }
    }
  });
  it("inactive admins cannot read orders, write products, or elevate themselves", async () => {
    const db = env.authenticatedContext("admin2").firestore();
    await assertFails(getDoc(doc(db, "orders/o1")));
    await assertFails(setDoc(doc(db, "products/active1"), { stock: 1000 }));
    await assertFails(setDoc(doc(db, "admins/admin2"), { active: true }));
  });
});
