import { readFileSync } from "node:fs";
import { load } from "js-yaml";

export interface SubjectChannels {
  github?: string;
  x?: string;
  openalex?: string;
  blog?: string;
}

export interface Subject {
  id: string;
  name: string;
  channels: SubjectChannels;
}

const ID_PATTERN = /^[a-z0-9-]+$/;
const CHANNEL_KEYS = ["github", "x", "openalex", "blog"] as const;

function channelString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Parse and fully validate a subjects.yaml document. Throws a descriptive Error on any violation. */
export function parseSubjects(yamlText: string): Subject[] {
  const doc = load(yamlText);
  if (!doc || typeof doc !== "object" || !Array.isArray((doc as { subjects?: unknown }).subjects)) {
    throw new Error("subjects.yaml: a top-level 'subjects' array is required");
  }
  const rawList = (doc as { subjects: unknown[] }).subjects;

  const seen = new Set<string>();
  const subjects: Subject[] = [];

  rawList.forEach((entry, i) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`subjects[${i}]: each subject must be a mapping`);
    }
    const e = entry as Record<string, unknown>;

    const id = e.id;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error(`subjects[${i}]: 'id' is required and must be a non-empty string`);
    }
    if (id.startsWith("trap-")) {
      throw new Error(
        `subjects[${i}] id "${id}": the 'trap-' prefix is reserved for planted calibration traps ` +
          `(see docs/trap-authoring.md). Rename this subject.`,
      );
    }
    if (!ID_PATTERN.test(id)) {
      throw new Error(`subjects[${i}] id "${id}": must match ^[a-z0-9-]+$`);
    }
    if (seen.has(id)) {
      throw new Error(`subjects[${i}] id "${id}": duplicate id (ids must be unique)`);
    }
    seen.add(id);

    const name = e.name;
    if (typeof name !== "string" || name.length === 0) {
      throw new Error(`subjects[${i}] id "${id}": 'name' is required and must be a non-empty string`);
    }

    const rawChannels = e.channels;
    if (!rawChannels || typeof rawChannels !== "object") {
      throw new Error(`subjects[${i}] id "${id}": 'channels' is required and must be a mapping`);
    }
    const rc = rawChannels as Record<string, unknown>;

    const unknownKeys = Object.keys(rc).filter(
      (key) => !(CHANNEL_KEYS as readonly string[]).includes(key),
    );
    if (unknownKeys.length > 0) {
      throw new Error(
        `subjects[${i}] id "${id}": unknown channel key(s) ${unknownKeys
          .map((k) => `"${k}"`)
          .join(", ")} — expected one of github, x, openalex, blog`,
      );
    }

    const channels: SubjectChannels = {};
    for (const key of CHANNEL_KEYS) {
      const raw = rc[key];
      if (raw === undefined) continue;
      if (typeof raw !== "string") {
        throw new Error(
          `subjects[${i}] id "${id}": channel "${key}" must be a string, got ${typeof raw}`,
        );
      }
      const v = channelString(raw);
      if (v !== undefined) channels[key] = v;
    }
    if (Object.keys(channels).length === 0) {
      throw new Error(
        `subjects[${i}] id "${id}": at least one channel (github, x, openalex, blog) is required`,
      );
    }

    subjects.push({ id, name, channels });
  });

  return subjects;
}

/** Read and parse a subjects.yaml file from disk. */
export function loadSubjects(path: string): Subject[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if (err && typeof err === "object" && (err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `subjects.yaml not found — run: cp subjects.example.yaml subjects.yaml (looked for: ${path})`,
      );
    }
    throw err;
  }
  return parseSubjects(text);
}
