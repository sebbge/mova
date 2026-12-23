import {allLines} from './_lines';

export async function GET() {
  return new Response(JSON.stringify(await allLines()), {headers: {'content-type': 'application/json'}});
}
