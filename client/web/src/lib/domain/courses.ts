import type {CourseSide, LineCourse, RouteShape} from '~/lib/api/types';

const key = (name: string | null | undefined) =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toUpperCase();

export function courseSides(course: LineCourse): CourseSide[] {
  return [course.outbound, course.inbound].filter((s) => s !== undefined);
}

// the drawn shape, or its route and direction without shapes
export function holds(side: CourseSide, shape: RouteShape): boolean {
  if (shape.shape_id) return side.shapes.includes(shape.shape_id);
  return side.route_id === shape.route_id && side.direction_id === shape.direction_id;
}

export function sideOf(course: LineCourse | null, direction: number): CourseSide | undefined {
  return course ? (direction === 1 ? course.inbound : course.outbound) : undefined;
}

// through the stop, then most trips
function best(sides: CourseSide[], routeId: string | null = null): CourseSide | undefined {
  const rank = (s: CourseSide) => [Number(s.route_id === routeId), Number(s.serves), s.trips];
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

// a tapped arrival's, bus's or leg's destination
export function sideTo(courses: LineCourse[], destination: string, routeId: string | null): CourseSide | undefined {
  const sides = courses.flatMap(courseSides).filter((s) => key(s.destination) === key(destination));
  return best(sides, routeId);
}

// both ways A – B, one way A → B
export function courseName(course: LineCourse): string {
  const both = course.outbound && course.inbound;
  const side = course.outbound ?? course.inbound;
  if (!side?.origin) return side?.destination ?? '';
  return `${side.origin} ${both ? '–' : '→'} ${side.destination ?? ''}`;
}
