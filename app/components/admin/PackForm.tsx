import { useMemo, useState } from "react";
import { Form, Link } from "react-router";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/Input";
import { allocatePrices } from "~/lib/sets";
import { cn, formatCurrency } from "~/lib/utils";

export type PackFormCatalogColor = {
  name: string;
  hex: string;
};

export type PackFormCatalogProduct = {
  id: string;
  name: string;
  basePrice: number;
  status: string;
  colors?: PackFormCatalogColor[];
};

export type PackFormCatalogSet = {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  topName: string;
  pantsName: string;
};

export type PackFormItem =
  | { kind: "product"; productId: string; isPrimary: boolean; lineId: string }
  | { kind: "set"; bundleId: string; isPrimary: boolean; lineId: string };

export type PackFormValues = {
  id?: string;
  name?: string;
  slug?: string;
  description?: string | null;
  discountType?: "fixed" | "percent" | string;
  discountValue?: number;
  status?: string;
  items?: Array<
    | {
        kind: "product";
        productId: string;
        isPrimary: boolean;
        lineId?: string;
        lockedColorName?: string | null;
        lockedColorHex?: string | null;
      }
    | { kind: "set"; bundleId: string; isPrimary: boolean; lineId?: string }
  >;
  /** @deprecated Prefer items */
  products?: Array<{ productId: string; isPrimary: boolean }>;
};

type LockedColor = { name: string; hex: string };

type LineKey = string;

function newLineId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function itemKey(item: PackFormItem): LineKey {
  return item.kind === "set"
    ? `set:${item.bundleId}:${item.lineId}`
    : `product:${item.productId}:${item.lineId}`;
}

function parseKey(key: LineKey): PackFormItem | null {
  if (key.startsWith("set:")) {
    const rest = key.slice("set:".length);
    const sep = rest.indexOf(":");
    if (sep === -1) {
      // Legacy set:<id> without a line instance
      return { kind: "set", bundleId: rest, lineId: rest, isPrimary: false };
    }
    return {
      kind: "set",
      bundleId: rest.slice(0, sep),
      lineId: rest.slice(sep + 1),
      isPrimary: false,
    };
  }
  if (key.startsWith("product:")) {
    const rest = key.slice("product:".length);
    const sep = rest.indexOf(":");
    if (sep === -1) {
      // Legacy product:<id> without a line instance
      return { kind: "product", productId: rest, lineId: rest, isPrimary: false };
    }
    return {
      kind: "product",
      productId: rest.slice(0, sep),
      lineId: rest.slice(sep + 1),
      isPrimary: false,
    };
  }
  return null;
}

function normalizeInitialItems(
  pack?: PackFormValues
): PackFormItem[] {
  if (pack?.items?.length) {
    return pack.items.map((item, index) => {
      if (item.kind === "set") {
        return {
          kind: "set",
          bundleId: item.bundleId,
          isPrimary: item.isPrimary,
          lineId: item.lineId ?? `existing-${index}`,
        };
      }
      return {
        kind: "product",
        productId: item.productId,
        isPrimary: item.isPrimary,
        lineId: item.lineId ?? `existing-${index}`,
      };
    });
  }
  return (
    pack?.products?.map((item, index) => ({
      kind: "product" as const,
      productId: item.productId,
      isPrimary: item.isPrimary,
      lineId: `existing-${index}`,
    })) ?? []
  );
}

export function PackForm({
  catalog,
  setsCatalog = [],
  pack,
  submitLabel,
  cancelHref = "/admin/packs",
}: {
  catalog: PackFormCatalogProduct[];
  setsCatalog?: PackFormCatalogSet[];
  pack?: PackFormValues;
  submitLabel: string;
  cancelHref?: string;
}) {
  const initialItems = normalizeInitialItems(pack);
  const initialKeys = initialItems.map(itemKey);
  const initialPrimary =
    initialItems.find((item) => item.isPrimary)
      ? itemKey(initialItems.find((item) => item.isPrimary)!)
      : initialKeys[0] ?? "";

  const [selectedKeys, setSelectedKeys] = useState<LineKey[]>(initialKeys);
  const [primaryKey, setPrimaryKey] = useState(initialPrimary);
  const [lockedByKey, setLockedByKey] = useState<Record<string, LockedColor>>(() => {
    const map: Record<string, LockedColor> = {};
    (pack?.items ?? []).forEach((item, index) => {
      if (item.kind !== "product" || !item.lockedColorName) return;
      const key = itemKey({
        kind: "product",
        productId: item.productId,
        isPrimary: item.isPrimary,
        lineId: item.lineId ?? `existing-${index}`,
      });
      map[key] = {
        name: item.lockedColorName,
        hex: item.lockedColorHex ?? "#C4C4C4",
      };
    });
    return map;
  });
  const [productQuery, setProductQuery] = useState("");
  const [setQuery, setSetQuery] = useState("");
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<"fixed" | "percent">(
    pack?.discountType === "percent" ? "percent" : "fixed"
  );
  const [discountValue, setDiscountValue] = useState(String(pack?.discountValue ?? 0));

  const productById = useMemo(
    () => new Map(catalog.map((product) => [product.id, product])),
    [catalog]
  );
  const setById = useMemo(
    () => new Map(setsCatalog.map((set) => [set.id, set])),
    [setsCatalog]
  );

  const selected = selectedKeys
    .map((key) => {
      const parsed = parseKey(key);
      if (!parsed) return null;
      if (parsed.kind === "set") {
        const set = setById.get(parsed.bundleId);
        if (!set) {
          return {
            key,
            kind: "set" as const,
            id: parsed.bundleId,
            name: "Unavailable scrub set",
            detail: "Missing from catalog — remove it, or restore the set before saving.",
            basePrice: 0,
            missing: true,
            colors: [] as PackFormCatalogColor[],
            locked: null as LockedColor | null,
          };
        }
        return {
          key,
          kind: "set" as const,
          id: set.id,
          name: `${set.name} set`,
          detail: `${set.topName} + ${set.pantsName}`,
          basePrice: set.basePrice,
          missing: false,
          colors: [] as PackFormCatalogColor[],
          locked: null as LockedColor | null,
        };
      }
      const product = productById.get(parsed.productId);
      if (!product) {
        return {
          key,
          kind: "product" as const,
          id: parsed.productId,
          name: "Unavailable product",
          detail: "Missing from catalog — remove it before saving.",
          basePrice: 0,
          missing: true,
          colors: [] as PackFormCatalogColor[],
          locked: null as LockedColor | null,
        };
      }
      const colors = product.colors ?? [];
      const locked = lockedByKey[key] ?? null;
      return {
        key,
        kind: "product" as const,
        id: product.id,
        name: product.name,
        detail: locked ? locked.name : colors.length > 1 ? "Choose a colour" : null,
        basePrice: product.basePrice,
        missing: false,
        colors,
        locked,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  const hasMissingItems = selected.some((row) => row.missing);
  const needsColour = selected.some(
    (row) =>
      row.kind === "product" &&
      !row.missing &&
      row.colors.length > 1 &&
      !row.locked
  );

  const selectedSetCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const key of selectedKeys) {
      const parsed = parseKey(key);
      if (parsed?.kind !== "set") continue;
      counts.set(parsed.bundleId, (counts.get(parsed.bundleId) ?? 0) + 1);
    }
    return counts;
  }, [selectedKeys]);

  const selectedProductCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const key of selectedKeys) {
      const parsed = parseKey(key);
      if (parsed?.kind !== "product") continue;
      counts.set(parsed.productId, (counts.get(parsed.productId) ?? 0) + 1);
    }
    return counts;
  }, [selectedKeys]);

  const availableSets = useMemo(() => {
    const q = setQuery.trim().toLowerCase();
    return setsCatalog.filter((set) => {
      if (!q) return true;
      return (
        set.name.toLowerCase().includes(q) ||
        set.topName.toLowerCase().includes(q) ||
        set.pantsName.toLowerCase().includes(q)
      );
    });
  }, [setQuery, setsCatalog]);

  const availableProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return catalog.filter((product) => {
      if (product.status !== "active") return false;
      if (!q) return true;
      return product.name.toLowerCase().includes(q);
    });
  }, [catalog, productQuery]);

  const discountNum = Number(discountValue);
  const safeDiscount = Number.isFinite(discountNum) && discountNum >= 0 ? discountNum : 0;
  const sum = selected.reduce((total, row) => total + row.basePrice, 0);
  const sellPrice = allocatePrices(
    selected.map((row) => row.basePrice),
    discountType,
    safeDiscount
  ).total;

  function addKey(
    key: LineKey,
    label?: string,
    options?: { again?: boolean; defaultColor?: LockedColor | null }
  ) {
    if (!key) return;
    let added = false;
    setSelectedKeys((current) => {
      if (current.includes(key)) return current;
      added = true;
      return [...current, key];
    });
    setPrimaryKey((currentPrimary) => currentPrimary || key);
    if (options?.defaultColor) {
      setLockedByKey((current) => ({ ...current, [key]: options.defaultColor! }));
    }
    if (label) {
      const toastLabel = options?.again
        ? `${label} — pick a colour for this line in Bundle contents`
        : label;
      // Defer so we only toast when the key was actually new.
      queueMicrotask(() => {
        if (!added) return;
        setJustAdded(toastLabel);
        window.setTimeout(() => setJustAdded((msg) => (msg === toastLabel ? null : msg)), 2500);
      });
    }
  }

  function removeKey(key: LineKey) {
    setSelectedKeys((current) => {
      const next = current.filter((item) => item !== key);
      if (primaryKey === key) setPrimaryKey(next[0] ?? "");
      return next;
    });
    setLockedByKey((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function setLineColor(key: LineKey, color: LockedColor) {
    setLockedByKey((current) => ({ ...current, [key]: color }));
  }

  function moveKey(key: LineKey, direction: "up" | "down") {
    setSelectedKeys((current) => {
      const index = current.indexOf(key);
      if (index === -1) return current;
      const nextIndex = direction === "up" ? index - 1 : index + 1;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  return (
    <Form method="post" className="space-y-6">
      <input type="hidden" name="intent" value={pack?.id ? "update" : "create"} />
      {pack?.id && <input type="hidden" name="id" value={pack.id} />}
      <input type="hidden" name="primaryItemKey" value={primaryKey} />
      {selected.map((row) => (
        <span key={row.key}>
          <input type="hidden" name="itemKeys" value={row.key} />
          <input type="hidden" name="itemKinds" value={row.kind} />
          <input type="hidden" name="itemIds" value={row.id} />
          <input
            type="hidden"
            name="itemLockedColors"
            value={row.kind === "product" ? (row.locked?.name ?? "") : ""}
          />
          <input
            type="hidden"
            name="itemLockedColorHexes"
            value={row.kind === "product" ? (row.locked?.hex ?? "") : ""}
          />
        </span>
      ))}

      <section className="space-y-4 rounded-xl border border-charcoal/10 bg-white p-5">
        <h2 className="font-serif text-lg text-navy">Details</h2>
        <p className="text-sm text-charcoal/60">
          Bundles are promo offers. Add scrub sets and/or products below. For products with colours
          (like underscrubs), choose the colour in Bundle contents — add the same product twice with
          two colours when you want both in one bundle. Shoppers still pick size on the storefront.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" name="name" required defaultValue={pack?.name} />
          <Input
            label="Slug"
            name="slug"
            placeholder="auto-generated from name"
            defaultValue={pack?.slug}
          />
        </div>
        <Textarea
          label="Description"
          name="description"
          rows={3}
          className="min-h-[80px]"
          defaultValue={pack?.description ?? ""}
        />
        <Select label="Status" name="status" defaultValue={pack?.status ?? "draft"}>
          <option value="draft">Draft</option>
          <option value="active">Active</option>
        </Select>
      </section>

      {justAdded ? (
        <p
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          Added <span className="font-medium">{justAdded}</span>. It stays under Bundle contents —
          use Add another for a second colour of the same item.
        </p>
      ) : null}

      <section className="space-y-4 rounded-xl border border-charcoal/10 bg-white p-5">
        <div>
          <h2 className="font-serif text-lg text-navy">Add scrub sets</h2>
          <p className="mt-1 text-sm text-charcoal/60">
            Each set is top + pants as one configure unit. Add different sets, or use{" "}
            <span className="font-medium text-charcoal/80">Add another</span> on the same set so
            shoppers can pick two colours (for example Nova navy and Nova black).
          </p>
        </div>
        <Input
          label="Search sets"
          value={setQuery}
          onChange={(event) => setSetQuery(event.target.value)}
          placeholder="Filter scrub sets"
        />
        {setsCatalog.length === 0 ? (
          <p className="rounded-lg bg-sand/70 px-4 py-3 text-sm text-charcoal/70">
            No scrub sets yet.{" "}
            <Link to="/admin/sets/new" className="font-medium text-navy underline-offset-4 hover:underline">
              Create a set
            </Link>{" "}
            first, then come back.
          </p>
        ) : availableSets.length === 0 ? (
          <p className="rounded-lg bg-sand/70 px-4 py-3 text-sm text-charcoal/70">
            {setQuery.trim()
              ? "No matching sets. Clear search to see the full list."
              : "No scrub sets available."}
          </p>
        ) : (
          <ul className="divide-y divide-charcoal/10 rounded-lg border border-charcoal/10">
            {availableSets.slice(0, 40).map((set) => {
              const already = selectedSetCounts.get(set.id) ?? 0;
              return (
                <li
                  key={set.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-charcoal">{set.name} set</p>
                    <p className="text-sm text-charcoal/55">
                      {set.topName} + {set.pantsName} · {formatCurrency(set.basePrice)}
                      {already > 0 ? ` · in bundle ×${already}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() =>
                      addKey(`set:${set.id}:${newLineId()}`, `${set.name} set`, {
                        again: already > 0,
                      })
                    }
                  >
                    {already > 0 ? "Add another" : "Add set"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-charcoal/10 bg-white p-5">
        <div>
          <h2 className="font-serif text-lg text-navy">Add other products</h2>
          <p className="mt-1 text-sm text-charcoal/60">
            Accessories, underscrubs, and jumpsuits (scrub tops and pants belong in sets above). Use{" "}
            <span className="font-medium text-charcoal/80">Add another</span> then pick a different
            colour on each line in Bundle contents. A bundle needs at least two units total.
          </p>
        </div>

        <Input
          label="Search products"
          value={productQuery}
          onChange={(event) => setProductQuery(event.target.value)}
          placeholder="Type to filter accessories or underscrubs"
        />
        {availableProducts.length === 0 ? (
          <p className="rounded-lg bg-sand/70 px-4 py-3 text-sm text-charcoal/70">
            {productQuery.trim()
              ? "No matching products."
              : "No active accessories or underscrubs available to add."}
          </p>
        ) : (
          <ul className="divide-y divide-charcoal/10 rounded-lg border border-charcoal/10">
            {availableProducts.slice(0, 40).map((product) => {
              const already = selectedProductCounts.get(product.id) ?? 0;
              return (
                <li
                  key={product.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-charcoal">{product.name}</p>
                    <p className="text-sm text-charcoal/55">
                      {formatCurrency(product.basePrice)}
                      {already > 0 ? ` · in bundle ×${already}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      const colors = product.colors ?? [];
                      addKey(`product:${product.id}:${newLineId()}`, product.name, {
                        again: already > 0,
                        defaultColor: colors.length === 1 ? colors[0] : null,
                      });
                    }}
                  >
                    {already > 0 ? "Add another" : "Add product"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-charcoal/10 bg-white p-5">
        <div>
          <h2 className="font-serif text-lg text-navy">
            Bundle contents
            {selected.length > 0 ? (
              <span className="ml-2 text-base font-sans font-normal text-charcoal/50">
                ({selected.length})
              </span>
            ) : null}
          </h2>
          <p className="mt-1 text-sm text-charcoal/60">
            Each row is one unit on the storefront. For multi-colour products, pick the colour here —
            shoppers only choose size. Mark one item as primary for the card collage.
          </p>
        </div>

        {selected.length === 0 ? (
          <p className="rounded-lg bg-sand/70 px-4 py-3 text-sm text-charcoal/70">
            No items yet. Use Add scrub sets or Add other products above.
          </p>
        ) : (
          <ul className="space-y-2">
            {selected.map((row, index) => {
              const isPrimary = row.key === primaryKey;
              return (
                <li
                  key={row.key}
                  className={cn(
                    "flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5",
                    row.missing
                      ? "border-red-200 bg-red-50"
                      : isPrimary
                        ? "border-navy/30 bg-navy/5"
                        : "border-charcoal/10 bg-white"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-charcoal">
                      {row.name}
                      {row.kind === "set" && (
                        <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-charcoal/45">
                          Set
                        </span>
                      )}
                      {row.missing && (
                        <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-red-700">
                          Missing
                        </span>
                      )}
                      {isPrimary && !row.missing && (
                        <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-navy">
                          Primary
                        </span>
                      )}
                    </p>
                    <p className={cn("text-sm", row.missing ? "text-red-700/80" : "text-charcoal/55")}>
                      {row.missing
                        ? row.detail
                        : `${row.detail ? `${row.detail} · ` : ""}${formatCurrency(row.basePrice)}`}
                    </p>
                    {row.kind === "product" && !row.missing && row.colors.length > 1 ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label={`Colour for ${row.name}`}>
                        {row.colors.map((color) => {
                          const selectedColor = row.locked?.name === color.name;
                          return (
                            <button
                              key={color.name}
                              type="button"
                              onClick={() => setLineColor(row.key, color)}
                              className={cn(
                                "inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors",
                                selectedColor
                                  ? "border-navy bg-navy text-white"
                                  : "border-charcoal/20 text-charcoal hover:border-navy/40"
                              )}
                              aria-pressed={selectedColor}
                            >
                              <span
                                className="size-3.5 rounded-full border border-black/10"
                                style={{ backgroundColor: color.hex }}
                                aria-hidden
                              />
                              {color.name}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isPrimary && !row.missing && (
                      <button
                        type="button"
                        onClick={() => setPrimaryKey(row.key)}
                        className="min-h-11 rounded-full border border-navy px-3 text-xs font-medium text-navy hover:bg-navy hover:text-white"
                      >
                        Set primary
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => moveKey(row.key, "up")}
                      disabled={index === 0}
                      className="min-h-11 min-w-11 rounded border border-charcoal/20 text-sm disabled:opacity-40"
                      aria-label={`Move ${row.name} up`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveKey(row.key, "down")}
                      disabled={index === selected.length - 1}
                      className="min-h-11 min-w-11 rounded border border-charcoal/20 text-sm disabled:opacity-40"
                      aria-label={`Move ${row.name} down`}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeKey(row.key)}
                      className="min-h-11 rounded-full px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                      aria-label={`Remove ${row.name}`}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-charcoal/10 bg-white p-5">
        <div>
          <h2 className="font-serif text-lg text-navy">Pricing</h2>
          <p className="mt-1 text-sm text-charcoal/60">
            Estimated from base prices (sets use top + pants sum). Shoppers see the discounted total
            after they pick colour/size.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Discount type"
            name="discountType"
            value={discountType}
            onChange={(event) =>
              setDiscountType(event.target.value === "percent" ? "percent" : "fixed")
            }
          >
            <option value="fixed">Fixed amount off</option>
            <option value="percent">Percent off</option>
          </Select>
          <Input
            label="Discount value"
            name="discountValue"
            type="number"
            min={0}
            step="0.01"
            value={discountValue}
            onChange={(event) => setDiscountValue(event.target.value)}
          />
        </div>
        <dl className="grid gap-3 rounded-lg bg-sand/60 px-4 py-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-charcoal/55">Sum</dt>
            <dd className="text-base font-medium text-charcoal">{formatCurrency(sum)}</dd>
          </div>
          <div>
            <dt className="text-charcoal/55">Discount</dt>
            <dd className="text-base font-medium text-charcoal">
              {discountType === "percent"
                ? `${safeDiscount}%`
                : formatCurrency(safeDiscount)}
            </dd>
          </div>
          <div>
            <dt className="text-charcoal/55">Bundle price</dt>
            <dd className="text-base font-semibold text-navy">{formatCurrency(sellPrice)}</dd>
          </div>
        </dl>
      </section>

      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          disabled={selectedKeys.length < 2 || !primaryKey || hasMissingItems || needsColour}
        >
          {submitLabel}
        </Button>
        <Link
          to={cancelHref}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-navy px-5 text-sm font-medium text-navy hover:bg-navy hover:text-white"
        >
          Cancel
        </Link>
      </div>
      {hasMissingItems && (
        <p className="text-sm text-red-700">
          Remove unavailable items from Bundle contents before saving.
        </p>
      )}
      {needsColour && (
        <p className="text-sm text-red-700">
          Choose a colour for each multi-colour product in Bundle contents.
        </p>
      )}
      {selectedKeys.length < 2 && (
        <p className="text-sm text-charcoal/55">
          Add at least two items (two sets, or a set plus a product) to save this bundle.
        </p>
      )}
    </Form>
  );
}
