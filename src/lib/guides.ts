import raw from '../data/guides.json';
import type { Color, Course, CourseLine } from './types';

export interface Guide {
  id: string;
  title: string;
  families: string[];
  side: Color;
  root: string;
  gambit?: boolean;
  idea: string;
  white: string[];
  black: string[];
  pitfalls: string[];
  lines: CourseLine[];
}

export const GUIDES: Guide[] = raw.map((g) => ({ ...g, side: g.side as Color, lines: g.lines.map((l) => ({ ...l, sans: l.sans.split(' ') })) }));

export const guideFor = (family: string, color?: Color): Guide | undefined =>
  GUIDES.find((g) => g.families.includes(family) && (!color || g.side === color)) ?? (color === 'black' && family === 'London System' ? GUIDES.find((g) => g.id === 'anti-london') : undefined);

export const guideCourse = (g: Guide): Course => ({ id: `guide|${g.id}`, name: g.title, color: g.side, lines: g.lines, created: 0, origin: 'guide' });
export const GUIDE_COURSES: Course[] = GUIDES.map(guideCourse);
