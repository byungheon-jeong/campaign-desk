import type { StoryEntry } from "./entry";
import { india } from "./india";
import { plateAndHome } from "./plate-and-home";
import { peninsula } from "./peninsula";
import { march1811 } from "./march-1811";
import { people } from "./people";
import { household } from "./household";
import { outside } from "./outside";

export { STORY_CREATED_AT, toMemoryInput } from "./entry";
export type { StoryEntry } from "./entry";

/** Every story entry, in shelf order: the years in sequence, then standing subjects, the household, and out-of-character notes. */
export const rawStory: StoryEntry[] = [...india, ...plateAndHome, ...peninsula, ...march1811, ...people, ...household, ...outside];
