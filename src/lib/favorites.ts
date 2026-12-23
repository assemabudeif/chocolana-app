import { Timestamp, type DocumentReference, type DocumentSnapshot, type Firestore, type QueryDocumentSnapshot, type Transaction } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";
import type { CustomerIdentity } from "./customer-account";

export const FAVORITES_LIMIT = 100;

export interface Favorite {
  productId: string;
  addedAt: string;
  available: boolean;
}

/** Pure merge planner: union in input order, bounded by the limit. */
export function planFavoriteMerge(
  existingIds: readonly string[],
  incomingIds: readonly string[],
  limit: number = FAVORITES_LIMIT,
): { toAdd: string[]; skipped: number } {
  const existing = new Set(existingIds);
  const seen = new Set<string>();
  const toAdd: string[] = [];
  let skipped = 0;
  for (const id of incomingIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (existing.has(id)) continue;
    if (existing.size + toAdd.length >= limit) {
      skipped++;
      continue;
    }
    toAdd.push(id);
  }
  return { toAdd, skipped };
}

const favoritesRef = (identity: CustomerIdentity) =>
  db().collection("users").doc(identity.uid).collection("favorites");

async function availability(productIds: string[]): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  if (!productIds.length) return result;
  const firestore = db();
  const productSnaps = await firestore.getAll(...productIds.map((id) => firestore.collection("products").doc(id)));
  const categoryIds = new Set<string>();
  for (const snap of productSnaps) {
    const categoryId = snap.data()?.categoryId;
    if (snap.exists && typeof categoryId === "string" && categoryId && !categoryId.includes("/")) categoryIds.add(categoryId);
  }
  const categoryActive = new Map<string, boolean>();
  if (categoryIds.size) {
    const categorySnaps = await firestore.getAll(
      ...[...categoryIds].map((id) => firestore.collection("categories").doc(id)),
    );
    for (const snap of categorySnaps) categoryActive.set(snap.id, snap.exists && snap.data()?.active === true);
  }
  for (const snap of productSnaps) {
    const d = snap.data();
    result.set(
      snap.id,
      Boolean(
        snap.exists && d?.active === true && typeof d?.categoryId === "string" &&
        categoryActive.get(d.categoryId) && typeof d?.stock === "number" && d.stock > 0,
      ),
    );
  }
  return result;
}

async function toFavorites(docs: QueryDocumentSnapshot[]): Promise<Favorite[]> {
  const sorted = [...docs].sort((a, b) => {
    const at = a.data().createdAt instanceof Timestamp ? a.data().createdAt.toMillis() : 0;
    const bt = b.data().createdAt instanceof Timestamp ? b.data().createdAt.toMillis() : 0;
    return bt - at || a.id.localeCompare(b.id);
  });
  const available = await availability(sorted.map((doc) => doc.id));
  return sorted.map((doc) => ({
    productId: doc.id,
    addedAt: doc.data().createdAt instanceof Timestamp ? doc.data().createdAt.toDate().toISOString() : new Date(0).toISOString(),
    available: available.get(doc.id) === true,
  }));
}

export async function listFavorites(identity: CustomerIdentity): Promise<Favorite[]> {
  const snap = await favoritesRef(identity).get();
  return toFavorites(snap.docs);
}

function assertProductId(productId: string): void {
  if (!productId || productId.includes("/") || productId.length > 128 || productId === "merge") {
    throw new ApiError(400, "VALIDATION", "Invalid productId");
  }
}

/** Visibility/availability read inside a transaction, before any writes. */
async function readProductState(
  tx: Transaction,
  firestore: Firestore,
  productIds: string[],
): Promise<{ visible: Set<string>; available: Map<string, boolean> }> {
  const visible = new Set<string>();
  const available = new Map<string, boolean>();
  if (!productIds.length) return { visible, available };
  const productSnaps: DocumentSnapshot[] = await tx.getAll(
    ...productIds.map((id) => firestore.collection("products").doc(id)),
  );
  const categoryIds = new Set<string>();
  for (const snap of productSnaps) {
    const categoryId = snap.data()?.categoryId;
    if (snap.exists && typeof categoryId === "string" && categoryId && !categoryId.includes("/")) {
      categoryIds.add(categoryId);
    }
  }
  const categoryActive = new Map<string, boolean>();
  if (categoryIds.size) {
    const categorySnaps: DocumentSnapshot[] = await tx.getAll(
      ...[...categoryIds].map((id) => firestore.collection("categories").doc(id)),
    );
    for (const snap of categorySnaps) {
      categoryActive.set(snap.id, snap.exists && snap.data()?.active === true);
    }
  }
  for (const snap of productSnaps) {
    const d = snap.data();
    // A product a customer may newly favorite: exists, active, category
    // active. Sold-out is allowed (availability additionally needs stock).
    const isVisible = Boolean(
      snap.exists && d?.active === true && typeof d?.categoryId === "string" &&
      categoryActive.get(d.categoryId),
    );
    if (isVisible) visible.add(snap.id);
    available.set(snap.id, isVisible && typeof d?.stock === "number" && d.stock > 0);
  }
  return { visible, available };
}

function writeParentMeta(
  tx: Transaction,
  parentRef: DocumentReference,
  parentExists: boolean,
  identity: CustomerIdentity,
  now: Timestamp,
  touchFavorites: boolean,
): void {
  if (!parentExists) {
    // Initialize a real profile document, not a favorites-only stub.
    tx.create(parentRef, {
      displayName: identity.displayName,
      phone: null,
      createdAt: now,
      updatedAt: now,
      favoritesUpdatedAt: now,
    });
  } else if (touchFavorites) {
    tx.set(parentRef, { favoritesUpdatedAt: now, updatedAt: now }, { merge: true });
  }
}

export async function putFavorite(
  identity: CustomerIdentity,
  productId: string,
): Promise<{ favorite: Favorite; created: boolean }> {
  assertProductId(productId);
  const firestore = db();
  const collection = favoritesRef(identity);
  const ref = collection.doc(productId);
  const parentRef = firestore.collection("users").doc(identity.uid);
  return firestore.runTransaction(async (tx) => {
    // All reads first: parent (serialization point for the limit), the
    // favorite itself, the full collection for the count, and product /
    // category visibility. The returned favorite is built from this
    // snapshot, so a concurrent DELETE cannot turn it into undefined.
    const parent = await tx.get(parentRef);
    const existing = await tx.get(ref);
    const all = await tx.get(collection);
    const { visible, available } = await readProductState(tx, firestore, [productId]);
    if (!existing.exists && !visible.has(productId)) {
      // Hidden products are indistinguishable from deleted ones for new favorites.
      throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
    }
    if (!existing.exists && all.size >= FAVORITES_LIMIT) {
      throw new ApiError(409, "FAVORITES_LIMIT", `Maximum ${FAVORITES_LIMIT} favorites`);
    }
    const now = Timestamp.now();
    const createdAt =
      existing.exists && existing.data()?.createdAt instanceof Timestamp
        ? (existing.data()!.createdAt as Timestamp)
        : now;
    writeParentMeta(tx, parentRef, parent.exists, identity, now, !existing.exists);
    if (!existing.exists) tx.create(ref, { productId, createdAt: now, updatedAt: now });
    return {
      favorite: {
        productId,
        addedAt: createdAt.toDate().toISOString(),
        available: available.get(productId) === true,
      },
      created: !existing.exists,
    };
  });
}

export async function deleteFavorite(identity: CustomerIdentity, productId: string): Promise<{ deleted: true }> {
  assertProductId(productId);
  await favoritesRef(identity).doc(productId).delete();
  return { deleted: true };
}

export async function mergeFavorites(
  identity: CustomerIdentity,
  productIds: string[],
): Promise<{ favorites: Favorite[]; added: number; skipped: number; limit: number }> {
  if (!Array.isArray(productIds) || productIds.length > FAVORITES_LIMIT) {
    throw new ApiError(400, "VALIDATION", `productIds must be an array of at most ${FAVORITES_LIMIT} ids`);
  }
  for (const id of productIds) {
    if (typeof id !== "string") throw new ApiError(400, "VALIDATION", "Invalid productId");
    assertProductId(id);
  }
  const firestore = db();
  const unique = [...new Set(productIds)];
  const collection = favoritesRef(identity);
  const parentRef = firestore.collection("users").doc(identity.uid);
  return firestore.runTransaction(async (tx) => {
    const parent = await tx.get(parentRef);
    const all = await tx.get(collection);
    const existingIds = all.docs.map((doc) => doc.id);
    // Visibility + availability for existing and incoming ids are read in
    // this transaction, before writes, and the response is the fixed
    // snapshot built here — never a post-transaction list.
    const { visible, available } = await readProductState(
      tx,
      firestore,
      [...new Set([...existingIds, ...unique])],
    );
    const plan = planFavoriteMerge(existingIds, unique.filter((id) => visible.has(id)));
    const now = Timestamp.now();
    writeParentMeta(tx, parentRef, parent.exists, identity, now, plan.toAdd.length > 0);
    for (const id of plan.toAdd) {
      tx.create(collection.doc(id), { productId: id, createdAt: now, updatedAt: now });
    }
    const entries = [
      ...all.docs.map((doc) => ({
        productId: doc.id,
        createdAt:
          doc.data().createdAt instanceof Timestamp
            ? (doc.data().createdAt as Timestamp)
            : Timestamp.fromMillis(0),
      })),
      ...plan.toAdd.map((id) => ({ productId: id, createdAt: now })),
    ].sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis() || a.productId.localeCompare(b.productId));
    return {
      favorites: entries.map((entry) => ({
        productId: entry.productId,
        addedAt: entry.createdAt.toDate().toISOString(),
        available: available.get(entry.productId) === true,
      })),
      added: plan.toAdd.length,
      skipped: plan.skipped + (unique.length - unique.filter((id) => visible.has(id)).length),
      limit: FAVORITES_LIMIT,
    };
  });
}
