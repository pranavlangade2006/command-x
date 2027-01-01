export type Entry = {
  id: string; userId: string; name: string; action: string; rationale: string | null;
  confidence: number | null; at: string; elapsedMs: number | null; reportIds: string[] | null;
};
export type Quote = { decisionId: string; text: string };
export type Term = { term: string; count: number; decisionIds: string[] };
export type Reflection = {
  method: "extractive" | "fallback" | "empty"; summary: Quote[]; uncertainties: Quote[];
  keywords: Term[]; gaps: Term[]; questions: string[];
};
export type Activity = {
  id: string; at: string; type: string; detail: string;
};
export type Review = {
  teams: { id: string; name: string }[];
  exerciseId: string; title: string; description: string; status: string; audience: string;
  label: string; startedAt: string | null; endedAt: string | null;
  participants: { id: string; name: string; decisions: number; firstResponseMs: number | null }[];
  stats: {
    participants: number; respondents: number; participation: number | null; decisions: number;
    activeMs: number | null; averageMs: number | null; medianMs: number | null; samples: number;
    confidence: { label: string; count: number }[]; deliveries: Record<string, number>;
    simulations: number; simulationTypes: Record<string, number>;
  };
  decisions: Entry[]; events: Activity[]; reflection: Reflection;
};
export type Revision = {
  id: string; version: number; audience: string; generatedAt: string; status: string;
};
export type Report = Revision & { snapshot: Review };
