import { CTAButtons } from "@/components/homepage/CTAButtons";

const STEPS = [
  {
    title: "Build your profile",
    description:
      "Upload your resume and JobPilot fills in your profile for you. Review it, adjust anything, and generate a clean PDF resume from it.",
  },
  {
    title: "Find and score jobs",
    description:
      "Search by title and location. Each listing is scored against your skills and experience, with what matches and what's missing.",
  },
  {
    title: "Research before you apply",
    description:
      "One click sends an agent to read the company's own site and summarise what they do, their tech stack, where you stand out and what to ask in the interview.",
  },
];

export function HowItWorks() {
  return (
    <>
      <section className="py-24 bg-surface">
        <div className="max-w-[1440px] mx-auto px-8">
          <p className="text-xs font-semibold tracking-widest text-accent uppercase mb-4 text-center">
            How It Works
          </p>
          <h2 className="text-3xl md:text-4xl font-bold text-text-black leading-tight mb-12 text-center">
            Three steps from resume to shortlist
          </h2>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="rounded-2xl border border-border bg-background p-6"
              >
                <p className="text-sm font-semibold text-accent mb-3">
                  Step {index + 1}
                </p>
                <h3 className="text-base font-semibold text-text-primary mb-2">
                  {step.title}
                </h3>
                <p className="text-sm text-text-secondary leading-relaxed">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="relative overflow-hidden py-24">
        <div className="absolute inset-0 bg-surface">
          <div className="absolute inset-0 bg-gradient-to-r from-accent-light/30 via-surface to-info-light/30" />
          <div className="absolute top-1/2 left-1/4 h-64 w-64 -translate-y-1/2 rounded-full bg-accent-light/40 blur-3xl" />
          <div className="absolute top-1/2 right-1/4 h-64 w-64 -translate-y-1/2 rounded-full bg-info-light/40 blur-3xl" />
        </div>

        <div className="relative z-10 max-w-3xl mx-auto px-8 text-center">
          <h2 className="text-3xl md:text-4xl font-bold text-text-black leading-tight mb-6">
            Your next job search can feel a lot less overwhelming
          </h2>
          <p className="text-base md:text-lg text-text-secondary leading-relaxed mb-10">
            Set up your profile, upload your resume, and start finding matches
            in minutes.
          </p>
          <CTAButtons />
        </div>
      </section>
    </>
  );
}
