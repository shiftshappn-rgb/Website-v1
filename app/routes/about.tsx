import type { ReactNode } from "react";
import type { Route } from "./+types/about";
import {
  ArrowRight,
  Clock,
  DollarSign,
  MapPin,
  ShieldOff,
} from "lucide-react";
import { Link } from "react-router";
import { LinkButton } from "~/components/ui/Button";
import {
  ABOUT_CTAS,
  ABOUT_HERO,
  ABOUT_MEDIA,
  ABOUT_SCRUBS,
  ABOUT_SEO,
  SHIFT_DROP,
  STAND_FOR,
  WE_ASKED,
  WHERE_GOING,
  WHO_FOR,
  WHY_NAME,
  WHY_WE_STARTED,
} from "~/lib/about-story-content";
import { buildMeta } from "~/lib/seo";
import { useScrollReveal } from "~/lib/use-scroll-reveal";
import { cn } from "~/lib/utils";

export function meta({}: Route.MetaArgs) {
  return buildMeta({
    title: ABOUT_SEO.title,
    description: ABOUT_SEO.description,
    path: ABOUT_SEO.path,
    image: ABOUT_MEDIA.hero.src,
  });
}

function SectionEyebrow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "text-[11px] font-semibold uppercase tracking-[0.22em] text-sky",
        className
      )}
    >
      {children}
    </p>
  );
}

function RevealSection({
  children,
  className,
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const revealRef = useScrollReveal<HTMLElement>();
  return (
    <section ref={revealRef} id={id} className={className}>
      {children}
    </section>
  );
}

function Prose({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "max-w-[65ch] space-y-5 text-base leading-relaxed text-charcoal/75",
        className
      )}
    >
      {children}
    </div>
  );
}

function StoryImg({
  src,
  alt,
  className,
  imgClassName,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}) {
  return (
    <div className={cn("overflow-hidden bg-stone", className)}>
      <img
        src={src}
        alt={alt}
        className={cn("h-full w-full object-cover", imgClassName)}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
    </div>
  );
}

function BenefitIcon({
  icon,
}: {
  icon: (typeof SHIFT_DROP.benefits)[number]["icon"];
}) {
  const className = "size-5 shrink-0 text-sky";
  switch (icon) {
    case "fee":
      return <DollarSign className={className} aria-hidden />;
    case "duty":
      return <ShieldOff className={className} aria-hidden />;
    case "wait":
      return <Clock className={className} aria-hidden />;
    case "halifax":
      return <MapPin className={className} aria-hidden />;
  }
}

export default function About({}: Route.ComponentProps) {
  return (
    <div className="bg-cream text-charcoal">
      {/* Hero — full-bleed fabric plane */}
      <section className="relative min-h-[88vh] overflow-hidden bg-charcoal text-white">
        <img
          src={ABOUT_MEDIA.hero.src}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
          loading="eager"
          fetchPriority="high"
          decoding="async"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-charcoal/92 via-charcoal/72 to-charcoal/25"
          aria-hidden
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-charcoal/70 via-transparent to-charcoal/40"
          aria-hidden
        />
        <div className="relative mx-auto flex min-h-[88vh] max-w-7xl flex-col justify-end px-4 pb-16 pt-28 sm:px-6 lg:justify-center lg:px-8 lg:pb-24 lg:pt-32">
          <SectionEyebrow className="text-gold">{ABOUT_HERO.eyebrow}</SectionEyebrow>
          <h1 className="mt-4 max-w-3xl font-serif text-5xl leading-[1.05] tracking-tight text-white sm:text-6xl lg:text-7xl">
            {ABOUT_HERO.headline}
          </h1>
          <div className="mt-5 h-1.5 w-24 rounded-full bg-gold" aria-hidden />
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/75">
            {ABOUT_HERO.support}
          </p>
          <p className="mt-5 max-w-xl font-serif text-xl italic text-sand sm:text-2xl">
            {ABOUT_HERO.careLine}
          </p>
        </div>
      </section>

      {/* Why we started */}
      <RevealSection className="border-b border-charcoal/8">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll max-w-3xl">
            <SectionEyebrow>{WHY_WE_STARTED.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-navy sm:text-4xl">
              {WHY_WE_STARTED.headline}
            </h2>
            <Prose className="mt-8">
              {WHY_WE_STARTED.paragraphs.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </Prose>
          </div>
        </div>
      </RevealSection>

      {/* We asked */}
      <RevealSection className="relative overflow-hidden border-b border-charcoal/8 bg-sand/50">
        <div
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/3 bg-[radial-gradient(ellipse_at_center,rgba(29,78,120,0.08),transparent_70%)] lg:block"
          aria-hidden
        />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll">
            <SectionEyebrow>{WE_ASKED.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 max-w-2xl font-serif text-3xl text-navy sm:text-4xl">
              {WE_ASKED.headline}
            </h2>
            <Prose className="mt-8">
              {WE_ASKED.intro.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </Prose>

            <div className="mt-12 space-y-10">
              {WE_ASKED.quotes.map((quote, i) => (
                <blockquote
                  key={quote.text.slice(0, 40)}
                  className={cn(
                    "max-w-3xl border-l-2 border-terracotta/70 pl-6",
                    i === 1 && "lg:ml-[12%]",
                    i === 2 && "lg:ml-[6%]"
                  )}
                >
                  <p className="font-serif text-2xl leading-snug text-navy sm:text-3xl">
                    “{quote.text}”
                  </p>
                  <cite className="mt-4 block text-sm not-italic text-charcoal/55">
                    — {quote.cite}
                  </cite>
                </blockquote>
              ))}
            </div>

            <div className="mt-14 grid max-w-4xl gap-8 border-t border-charcoal/10 pt-10 sm:grid-cols-[auto_1fr] sm:items-end">
              <p className="font-serif text-7xl leading-none text-navy tabular-nums sm:text-8xl">
                {WE_ASKED.stat.value}
                <span className="text-3xl text-charcoal/35">/{WE_ASKED.stat.of}</span>
              </p>
              <div>
                <p className="max-w-[65ch] text-base leading-relaxed text-charcoal/75">
                  {WE_ASKED.stat.label}
                </p>
                <p className="mt-5 max-w-[65ch] text-base leading-relaxed text-charcoal/75">
                  {WE_ASKED.closing}
                </p>
              </div>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* Why name */}
      <RevealSection className="border-b border-charcoal/8 bg-navy text-white">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll max-w-3xl">
            <SectionEyebrow className="text-gold">{WHY_NAME.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-white sm:text-4xl">
              {WHY_NAME.headline}
            </h2>
            <div className="mt-8 max-w-[65ch] space-y-5 text-base leading-relaxed text-white/75">
              {WHY_NAME.paragraphs.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </div>
          </div>
        </div>
      </RevealSection>

      {/* Shift Drop */}
      <RevealSection
        className="relative overflow-hidden border-b border-charcoal/8 bg-charcoal text-white"
        id="shift-drop"
      >
        <div
          className="pointer-events-none absolute -right-24 top-0 h-72 w-72 rounded-full bg-sky/10 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll">
            <SectionEyebrow className="text-sky">{SHIFT_DROP.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-white sm:text-4xl">
              {SHIFT_DROP.headline}
            </h2>
            <div className="mt-8 max-w-[65ch] space-y-5 text-base leading-relaxed text-white/75">
              {SHIFT_DROP.intro.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </div>

            <h3 className="mt-12 font-serif text-2xl text-white">
              {SHIFT_DROP.howHeadline}
            </h3>
            <p className="mt-2 max-w-[65ch] text-white/65">{SHIFT_DROP.howLead}</p>

            <ol className="mt-8 grid gap-8 border-t border-white/10 pt-8 sm:grid-cols-3">
              {SHIFT_DROP.steps.map((step) => (
                <li key={step.number}>
                  <span
                    className="font-serif text-4xl text-gold/90"
                    aria-hidden
                  >
                    {step.number}
                  </span>
                  <p className="mt-3 font-semibold text-white">{step.title}</p>
                  <p className="mt-2 text-sm leading-relaxed text-white/65">
                    {step.body}
                  </p>
                </li>
              ))}
            </ol>

            <p className="mt-12 text-sm font-semibold uppercase tracking-[0.16em] text-sky">
              {SHIFT_DROP.benefitsHeadline}
            </p>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {SHIFT_DROP.benefits.map((benefit) => (
                <li
                  key={benefit.label}
                  className="flex items-start gap-3 text-sm leading-relaxed text-white/80"
                >
                  <BenefitIcon icon={benefit.icon} />
                  <span>{benefit.label}</span>
                </li>
              ))}
            </ul>
            <p className="mt-8 max-w-[65ch] text-base leading-relaxed text-white/75">
              {SHIFT_DROP.closing}
            </p>
          </div>
        </div>
      </RevealSection>

      {/* Who for */}
      <RevealSection className="border-b border-charcoal/8">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll max-w-3xl">
            <SectionEyebrow>{WHO_FOR.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-navy sm:text-4xl">
              {WHO_FOR.headline}
            </h2>
            <ul className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm text-charcoal/65">
              {WHO_FOR.audiences.map((audience) => (
                <li
                  key={audience}
                  className="after:ml-4 after:text-charcoal/25 after:content-['·'] last:after:content-none"
                >
                  {audience}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-charcoal/55">{WHO_FOR.sizes}</p>
          </div>
        </div>
      </RevealSection>

      {/* Stand for */}
      <RevealSection className="border-b border-charcoal/8 bg-sand/40">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll max-w-3xl">
            <SectionEyebrow>{STAND_FOR.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-navy sm:text-4xl">
              {STAND_FOR.headline}
            </h2>
            <Prose className="mt-8">
              {STAND_FOR.paragraphs.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </Prose>
            <ul className="mt-10 grid gap-8 border-t border-charcoal/10 pt-8 sm:grid-cols-2">
              {STAND_FOR.commitments.map((item) => (
                <li key={item.title}>
                  <p className="text-sm font-semibold uppercase tracking-[0.14em] text-sky">
                    {item.title}
                  </p>
                  <p className="mt-2 text-base leading-relaxed text-charcoal/75">
                    {item.body}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </RevealSection>

      {/* About scrubs — fabric + stretch visuals */}
      <RevealSection className="border-b border-charcoal/8">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll">
            <SectionEyebrow>{ABOUT_SCRUBS.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-navy sm:text-4xl">
              {ABOUT_SCRUBS.headline}
            </h2>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-5">
            <StoryImg
              src={ABOUT_MEDIA.fabric.src}
              alt={ABOUT_MEDIA.fabric.alt}
              className="animate-on-scroll from-left aspect-[4/5] lg:col-span-2 lg:aspect-auto lg:min-h-[28rem]"
            />
            <div className="flex flex-col gap-4 lg:col-span-3">
              <StoryImg
                src={ABOUT_MEDIA.stretch.src}
                alt={ABOUT_MEDIA.stretch.alt}
                className="animate-on-scroll from-right aspect-[16/9] lg:aspect-[2/1]"
              />
              <dl className="animate-on-scroll grid flex-1 gap-6 border border-charcoal/8 bg-sand/30 p-6 sm:grid-cols-3 sm:p-8">
                {ABOUT_SCRUBS.specs.map((spec) => (
                  <div key={spec.label}>
                    <dt className="text-sm font-semibold uppercase tracking-[0.14em] text-sky">
                      {spec.label}
                    </dt>
                    <dd className="mt-3 text-sm leading-relaxed text-charcoal/75">
                      {spec.body}
                    </dd>
                  </div>
                ))}
              </dl>
              <Link
                to={ABOUT_SCRUBS.fabricLink.href}
                prefetch="intent"
                className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-navy transition-colors hover:text-terracotta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2"
              >
                {ABOUT_SCRUBS.fabricLink.label}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* Where we’re going */}
      <RevealSection className="border-b border-charcoal/8 bg-sand/30">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="animate-on-scroll">
            <SectionEyebrow>{WHERE_GOING.eyebrow}</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-navy sm:text-4xl">
              {WHERE_GOING.headline}
            </h2>
            <Prose className="mt-8">
              {WHERE_GOING.paragraphs.map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </Prose>
            <p className="mt-8 max-w-2xl font-serif text-2xl leading-snug text-navy sm:text-3xl">
              {WHERE_GOING.tagline}
            </p>
          </div>
        </div>
      </RevealSection>

      {/* Climax CTA */}
      <RevealSection className="bg-navy text-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="animate-on-scroll max-w-2xl">
            <SectionEyebrow className="text-gold">Join us</SectionEyebrow>
            <h2 className="mt-3 font-serif text-3xl text-white sm:text-4xl">
              Real shifts. Real scrubs.
            </h2>
            <p className="mt-4 text-base text-white/70">
              Follow {ABOUT_CTAS.followHandle} for Shift Drop updates — or shop the
              collection.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <LinkButton
                href={ABOUT_CTAS.primary.href}
                size="lg"
                className="bg-white text-navy hover:bg-sand"
              >
                {ABOUT_CTAS.primary.label}
              </LinkButton>
              <a
                href={ABOUT_CTAS.secondary.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/40 px-8 py-3.5 text-base font-medium text-white transition-colors hover:border-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
              >
                {ABOUT_CTAS.secondary.label}
              </a>
            </div>
            <Link
              to={ABOUT_CTAS.tertiary.href}
              prefetch="intent"
              className="mt-6 inline-flex min-h-11 items-center text-sm font-medium text-sand underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
            >
              {ABOUT_CTAS.tertiary.label}
            </Link>
          </div>
        </div>
      </RevealSection>
    </div>
  );
}
