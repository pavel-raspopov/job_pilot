"use client";

import { useId, type ReactNode } from "react";
import { ChartColumn, ChartSpline } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartPoint } from "@/types";

/*
 * The dashboard's three charts. Everything recharts touches lives in this one
 * client file, so the library stays out of every other route's bundle
 * (context/library-docs.md → recharts).
 *
 * Colours are theme variables passed as strings; SVG presentation attributes
 * accept var(). A misspelt variable renders black rather than failing loudly.
 */

const CHART_HEIGHT = 256;
// Server render has no DOM to measure; without a starting size recharts logs a
// zero-size warning and renders nothing until the client measures.
const INITIAL_DIMENSION = { width: 600, height: CHART_HEIGHT };

const GRID_PROPS = {
  vertical: false,
  stroke: "var(--color-border)",
  strokeDasharray: "4 4",
} as const;

const TICK = { fill: "var(--color-text-muted)", fontSize: 12 };

const AXIS_PROPS = {
  tickLine: false,
  axisLine: false,
  tick: TICK,
  tickMargin: 8,
} as const;

const TOOLTIP_PROPS = {
  cursor: { fill: "var(--color-surface-secondary)" },
  contentStyle: {
    borderRadius: 8,
    border: "1px solid var(--color-border)",
    boxShadow: "none",
    fontSize: 12,
  },
  labelStyle: { color: "var(--color-text-primary)", fontWeight: 500 },
} as const;

// left: pulls the Y axis in, but not so far that a three-digit tick ("100") is clipped.
const MARGIN = { top: 8, right: 8, bottom: 0, left: -12 };

function hasData(data: ChartPoint[]): boolean {
  return data.some((point) => point.value > 0);
}

type ChartCardProps = {
  headingId: string;
  title: string;
  /** Column headings for the screen-reader table. */
  categoryLabel: string;
  valueLabel: string;
  data: ChartPoint[];
  emptyIcon: ReactNode;
  emptyText: string;
  children: ReactNode;
};

/**
 * Card (surface) with a title, the Sample data caption, and either the chart
 * or an empty state. The chart itself is hidden from assistive technology; an
 * sr-only table carries the same numbers as text.
 */
function ChartCard({
  headingId,
  title,
  categoryLabel,
  valueLabel,
  data,
  emptyIcon,
  emptyText,
  children,
}: ChartCardProps) {
  return (
    <section
      aria-labelledby={headingId}
      className="bg-surface border border-border rounded-2xl p-6 shadow-card"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id={headingId} className="text-base font-semibold text-text-primary">
          {title}
        </h2>
        {/* Removed by Feature 17, when the chart reads the user's PostHog events. */}
        <p className="text-xs font-medium text-text-muted">Sample data</p>
      </div>

      {hasData(data) ? (
        <>
          {/* Below sm the five score-band labels sit 1-4px apart at 12px; 11px gives
              them room. CSS outranks the tick's font-size presentation attribute. */}
          <div
            aria-hidden="true"
            className="mt-6 h-64 max-sm:[&_.recharts-cartesian-axis-tick-value]:text-[11px]"
          >
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={INITIAL_DIMENSION}
            >
              {children}
            </ResponsiveContainer>
          </div>
          <table className="sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">{categoryLabel}</th>
                <th scope="col">{valueLabel}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((point) => (
                <tr key={point.label}>
                  <th scope="row">{point.label}</th>
                  <td>{point.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <div className="mt-6 flex h-64 flex-col items-center justify-center text-center">
          {emptyIcon}
          <p className="mt-3 text-sm text-text-muted">{emptyText}</p>
        </div>
      )}
    </section>
  );
}

const EMPTY_ICON_CLASS = "h-6 w-6 text-text-muted";

/**
 * A plain function, not a component: ResponsiveContainer sizes its direct child,
 * which must therefore be the chart element itself.
 */
function renderBars(data: ChartPoint[], fill: string, name: string) {
  return (
    <BarChart data={data} margin={MARGIN} accessibilityLayer={false}>
      <CartesianGrid {...GRID_PROPS} />
      <XAxis dataKey="label" interval={0} {...AXIS_PROPS} />
      <YAxis allowDecimals={false} width={48} {...AXIS_PROPS} />
      <Tooltip {...TOOLTIP_PROPS} />
      <Bar
        dataKey="value"
        name={name}
        fill={fill}
        radius={[4, 4, 0, 0]}
        maxBarSize={40}
      />
    </BarChart>
  );
}

/** Companies researched per weekday, Monday to Sunday. */
export function ResearchActivityChart({ data }: { data: ChartPoint[] }) {
  return (
    <ChartCard
      headingId="chart-research-activity"
      title="Company Research Activity"
      categoryLabel="Day"
      valueLabel="Companies researched"
      data={data}
      emptyIcon={<ChartColumn className={EMPTY_ICON_CLASS} aria-hidden="true" />}
      emptyText="No companies researched yet."
    >
      {renderBars(data, "var(--color-info)", "Researched")}
    </ChartCard>
  );
}

/** Jobs found per weekday, Monday to Sunday, as an area line. */
export function JobsFoundChart({ data }: { data: ChartPoint[] }) {
  // useId output contains characters that are awkward inside url(#…).
  const gradientId = `jobs-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <ChartCard
      headingId="chart-jobs-found"
      title="Jobs Found Over Time"
      categoryLabel="Day"
      valueLabel="Jobs found"
      data={data}
      emptyIcon={<ChartSpline className={EMPTY_ICON_CLASS} aria-hidden="true" />}
      emptyText="No jobs found yet. Run a search on Find Jobs."
    >
      <AreaChart data={data} margin={MARGIN} accessibilityLayer={false}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.2} />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID_PROPS} />
        {/* An area chart puts its first and last points on the plot edges; without
            padding the centred "Sun" label hangs past the SVG and is clipped. */}
        <XAxis
          dataKey="label"
          interval={0}
          padding={{ left: 16, right: 16 }}
          {...AXIS_PROPS}
        />
        <YAxis allowDecimals={false} width={48} {...AXIS_PROPS} />
        <Tooltip {...TOOLTIP_PROPS} cursor={{ stroke: "var(--color-border)" }} />
        <Area
          type="monotone"
          dataKey="value"
          name="Jobs found"
          stroke="var(--color-accent)"
          strokeWidth={3}
          fill={`url(#${gradientId})`}
          dot={false}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ChartCard>
  );
}

/** Saved jobs per match-score band, 50–60% to 90–100%. */
export function MatchScoreChart({ data }: { data: ChartPoint[] }) {
  return (
    <ChartCard
      headingId="chart-match-scores"
      title="Match Score Distribution"
      categoryLabel="Match score"
      valueLabel="Jobs"
      data={data}
      emptyIcon={<ChartColumn className={EMPTY_ICON_CLASS} aria-hidden="true" />}
      emptyText="No scored jobs yet."
    >
      {renderBars(data, "var(--color-success)", "Jobs")}
    </ChartCard>
  );
}
