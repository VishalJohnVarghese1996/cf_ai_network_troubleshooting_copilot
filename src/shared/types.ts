// Types shared by the Worker (agent + workflow) and the React client.

export const ISSUE_CATEGORIES = [
  "TLS",
  "DNS",
  "HTTP",
  "LOAD_BALANCER",
  "CDN_CACHE",
  "FIREWALL_WAF",
  "CONNECTIVITY",
  "ROUTING_BGP",
  "PERFORMANCE",
  "OTHER"
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  TLS: "TLS / Certificates",
  DNS: "DNS",
  HTTP: "HTTP / Application",
  LOAD_BALANCER: "Load Balancer / Origin",
  CDN_CACHE: "CDN / Caching",
  FIREWALL_WAF: "Firewall / WAF",
  CONNECTIVITY: "TCP / Connectivity",
  ROUTING_BGP: "Routing / BGP",
  PERFORMANCE: "Latency / Performance",
  OTHER: "Other"
};

export interface Classification {
  title: string;
  category: IssueCategory;
  secondaryCategories: IssueCategory[];
  confidence: number;
  rationale: string;
}

export interface Fact {
  label: string;
  value: string;
  evidence: string;
  significance: "high" | "medium" | "low";
}

export interface ExtractedFacts {
  summary: string;
  facts: Fact[];
  errorSignals: string[];
  affectedComponents: string[];
  missingInfo: string[];
}

export interface Fix {
  rank: number;
  title: string;
  reasoning: string;
  steps: string[];
  commands: string[];
  confidence: number;
  risk: "low" | "medium" | "high";
}

export interface RankedFixes {
  rootCauseHypothesis: string;
  fixes: Fix[];
  verification: string[];
}

/** Everything a completed diagnosis produces. */
export interface Findings {
  id: string;
  workflowId: string;
  createdAt: number;
  inputPreview: string;
  classification: Classification;
  extraction: ExtractedFacts;
  remediation: RankedFixes;
}

export type DiagnosisStepName = "classify" | "extract" | "rank";
export type StepStatus = "pending" | "running" | "complete" | "error";

export interface DiagnosisRun {
  workflowId: string;
  status: "running" | "complete" | "error";
  startedAt: number;
  steps: Record<DiagnosisStepName, StepStatus>;
  message?: string;
  error?: string;
}

/** Live state of an IncidentAgent; synced to every connected client. */
export interface IncidentState {
  title: string;
  createdAt: number;
  updatedAt: number;
  category: IssueCategory | null;
  diagnosis: DiagnosisRun | null;
  latestFindings: Findings | null;
}

export interface IncidentSummary {
  id: string;
  title: string;
  category: IssueCategory | null;
  status: "open" | "diagnosing" | "diagnosed";
  updatedAt: number;
}

/** Params passed from IncidentAgent to DiagnosisWorkflow. */
export interface DiagnosisParams {
  input: string;
  context?: string;
}

/** Progress payload sent from the workflow via reportProgress(). */
export interface DiagnosisProgress {
  step: DiagnosisStepName;
  status: StepStatus;
  message?: string;
  [key: string]: unknown;
}
