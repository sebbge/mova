import {allLines} from './_paths';

export async function GET() {
  return new Response(JSON.stringify(await allLines()), {headers: {'content-type': 'application/json'}});
}
