import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Cloud, Shirt, Wind } from "lucide-react";
import { Link } from "react-router";
import { RichTextHtml } from "~/components/storefront/RichTextHtml";
import { cn } from "~/lib/utils";

export type ProductInfoHighlight = {
  label: string;
  icon: "pockets" | "soft" | "antiWrinkle";
};

export type ProductInfoTabsProps = {
  intro?: string | null;
  note?: ReactNode;
  /** Rich HTML description (preferred). */
  descriptionHtml?: string | null;
  /** Legacy plain feature lines when descriptionHtml is absent. */
  features?: string[];
  fitSummary?: string | null;
  lengthGuide?: string | null;
  fabricName?: string | null;
  fabricDescription?: string | null;
  careInstructions?: string | null;
  fabricHref?: string;
  onOpenSizeChart?: () => void;
  highlights?: ProductInfoHighlight[];
  /** When false, Fit tab is omitted (e.g. badge reels). Default true. */
  showFitTab?: boolean;
  /** When false, Fabric tab is omitted. Default true. */
  showFabricTab?: boolean;
};

const DEFAULT_HIGHLIGHTS: ProductInfoHighlight[] = [
  { label: "Mobile-ready pockets", icon: "pockets" },
  { label: "Ridiculously soft", icon: "soft" },
  { label: "Anti-wrinkle", icon: "antiWrinkle" },
];

type InfoTabId = "details" | "fit" | "fabric";

function HighlightIcon({ icon }: { icon: ProductInfoHighlight["icon"] }) {
  const className = "size-4 text-charcoal/70";
  switch (icon) {
    case "pockets":
      return <Shirt className={className} aria-hidden strokeWidth={1.5} />;
    case "soft":
      return <Cloud className={className} aria-hidden strokeWidth={1.5} />;
    case "antiWrinkle":
      return <Wind className={className} aria-hidden strokeWidth={1.5} />;
  }
}

export function ProductInfoTabs({
  intro,
  note,
  descriptionHtml,
  features = [],
  fitSummary,
  lengthGuide,
  fabricName,
  fabricDescription,
  careInstructions,
  fabricHref = "/shiftknit",
  onOpenSizeChart,
  highlights,
  showFitTab = true,
  showFabricTab = true,
}: ProductInfoTabsProps) {
  const tabs = useMemo(() => {
    const ids: InfoTabId[] = ["details"];
    if (showFitTab) ids.push("fit");
    if (showFabricTab) ids.push("fabric");
    return ids;
  }, [showFitTab, showFabricTab]);

  const resolvedHighlights =
    highlights ??
    (showFitTab || showFabricTab ? DEFAULT_HIGHLIGHTS : []);

  const [tab, setTab] = useState<InfoTabId>("details");

  useEffect(() => {
    if (!tabs.includes(tab)) setTab("details");
  }, [tabs, tab]);

  const showTabBar = tabs.length > 1;

  return (
    <section className="mt-14">
      {showTabBar ? (
        <div
          className="flex rounded-full bg-[#efeee9] p-1"
          role="tablist"
          aria-label="Product information"
        >
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "h-11 flex-1 rounded-full text-[13px] capitalize transition-colors",
                tab === id
                  ? "bg-white font-medium text-charcoal shadow-sm"
                  : "text-charcoal/50 hover:text-charcoal/70"
              )}
            >
              {id}
            </button>
          ))}
        </div>
      ) : null}

      <div
        className={cn(
          "px-1 text-[15px] leading-7 text-charcoal/80",
          showTabBar ? "py-8" : "py-2"
        )}
      >
        {tab === "details" && (
          <div className="space-y-4">
            {intro ? <p>{intro}</p> : null}
            {note ? <p className="text-charcoal/65">{note}</p> : null}
            {descriptionHtml ? (
              <RichTextHtml html={descriptionHtml} />
            ) : features.length > 0 ? (
              <ul className="list-disc space-y-1.5 pl-5">
                {features.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        )}

        {tab === "fit" && showFitTab && (
          <div className="space-y-3">
            <p className="whitespace-pre-line">
              {fitSummary?.trim() ||
                "Classic fit. Runs true to size. If you are between sizes, size up."}
            </p>
            {lengthGuide ? <p>{lengthGuide}</p> : null}
            {onOpenSizeChart ? (
              <button
                type="button"
                onClick={onOpenSizeChart}
                className="underline underline-offset-4 hover:text-navy"
              >
                Size chart
              </button>
            ) : null}
          </div>
        )}

        {tab === "fabric" && showFabricTab && (
          <div className="space-y-3">
            {fabricName ? (
              <>
                <p className="font-medium text-charcoal">{fabricName}</p>
                {fabricDescription ? <p>{fabricDescription}</p> : null}
              </>
            ) : (
              <p>
                Every style is made in{" "}
                <Link
                  to={fabricHref}
                  className="font-medium text-charcoal underline underline-offset-4 hover:text-navy"
                >
                  SHIFTKNIT™
                </Link>
                — soft 4-way stretch that keeps up through a long shift.
              </p>
            )}
            {careInstructions ? (
              <p className="whitespace-pre-line">{careInstructions}</p>
            ) : (
              <p>Machine wash cold. Tumble dry low. Do not bleach.</p>
            )}
          </div>
        )}
      </div>

      {resolvedHighlights.length > 0 && (
        <ul className="grid gap-5 border-t border-charcoal/10 px-1 pt-8 sm:grid-cols-3">
          {resolvedHighlights.map((item) => (
            <li key={item.label} className="flex items-center gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-charcoal/20">
                <HighlightIcon icon={item.icon} />
              </span>
              <span className="text-[14px] font-medium text-charcoal">
                {item.label}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
