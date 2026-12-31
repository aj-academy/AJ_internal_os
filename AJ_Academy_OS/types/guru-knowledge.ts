export const GURU_KNOWLEDGE_CATEGORIES = [
  "company_profile",
  "courses_and_services",
  "pricing",
  "faqs",
  "sales_scripts",
  "templates",
  "brand_guidelines",
  "business_rules",
] as const;

export type GuruKnowledgeCategory = (typeof GURU_KNOWLEDGE_CATEGORIES)[number];

export const GURU_KNOWLEDGE_CATEGORY_LABELS: Record<GuruKnowledgeCategory, string> = {
  company_profile: "Company profile",
  courses_and_services: "Courses and services",
  pricing: "Pricing",
  faqs: "FAQs",
  sales_scripts: "Sales scripts",
  templates: "Templates",
  brand_guidelines: "Brand guidelines",
  business_rules: "Business rules",
};

export const GURU_KNOWLEDGE_STATUSES = ["draft", "published", "archived"] as const;

export type GuruKnowledgeStatus = (typeof GURU_KNOWLEDGE_STATUSES)[number];

export const GURU_KNOWLEDGE_STATUS_LABELS: Record<GuruKnowledgeStatus, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};

export type GuruKnowledgeEditor = {
  id: string;
  full_name: string | null;
  email: string | null;
};

export type GuruKnowledgeEntry = {
  id: string;
  brand: "aj";
  title: string;
  category: GuruKnowledgeCategory;
  content: string;
  status: GuruKnowledgeStatus;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  archived_at: string | null;
  created_by_profile?: GuruKnowledgeEditor | null;
  updated_by_profile?: GuruKnowledgeEditor | null;
};

export const GURU_TITLE_MAX = 200;
export const GURU_CONTENT_MAX = 50000;
export const GURU_SEARCH_MAX = 120;
