import type {CourseSide, LineCourse, LineTimetable, Variant} from '~/lib/api/types';
import {providerOf} from '~/lib/domain/providers';

const key = (name: string | null | undefined) =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toUpperCase();

export const DIRECTIONS = ['Ida', 'Vuelta'];

export function courseSides(course: LineCourse): CourseSide[] {
  return [course.outbound, course.inbound].filter((s) => s !== undefined);
}

export function holds(side: CourseSide, variant: Variant): boolean {
  return side.variants.includes(variant.variant_id);
}

export function sideOf(course: LineCourse | null, direction: number): CourseSide | undefined {
  return course ? (direction === 1 ? course.inbound : course.outbound) : undefined;
}

// through the stop, then most trips
function best(sides: CourseSide[]): CourseSide | undefined {
  const rank = (s: CourseSide) => [Number(s.serves), s.trips];
  return sides.reduce<CourseSide | undefined>((top, s) => {
    if (!top) return s;
    const [a, b] = [rank(s), rank(top)];
    const i = a.findIndex((v, j) => v !== b[j]);
    return i >= 0 && a[i] > b[i] ? s : top;
  }, undefined);
}

export function mainSide(courses: LineCourse[]): CourseSide | undefined {
  return best(courses.flatMap(courseSides));
}

export function sideTo(courses: LineCourse[], destination: string): CourseSide | undefined {
  const sides = courses.flatMap(courseSides).filter((s) => key(s.destination) === key(destination));
  return best(sides);
}

export function sideTimetable(line: string, side: CourseSide): LineTimetable | undefined {
  if (!side.days?.length) return undefined;
  const destination = side.destination ?? undefined;
  return {provider: providerOf(side.route_id), line, destination, origin: true, days: side.days};
}

export function courseName(course: LineCourse): string {
  const both = course.outbound && course.inbound;
  const side = course.outbound ?? course.inbound;
  if (!side?.origin) return side?.destination ?? '';
  return `${side.origin} ${both ? '⟷' : '→'} ${side.destination ?? ''}`;
}
