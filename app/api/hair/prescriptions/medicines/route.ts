import { json, withStaff } from '@/lib/hair/http';
import { enforceLimit } from '@/lib/hair/limits';
import { medicineSuggestions } from '@/lib/hair/repo/prescriptions';
import { text } from '@/lib/hair/validate';

export const runtime = 'nodejs';

/** Medicines the clinic has prescribed before, with their last directions (suggestions as you type). */
export async function GET(request: Request) {
  return withStaff(request, async (staff) => {
    await enforceLimit('search', staff.email);
    const q = text(new URL(request.url).searchParams.get('q'), 'search', 60) ?? '';
    return json({ medicines: await medicineSuggestions(q) });
  });
}
