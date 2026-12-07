import { json, readJson, withStaff } from '@/lib/hair/http';
import { createPrescription } from '@/lib/hair/repo/prescriptions';
import { id, optionalId } from '@/lib/hair/validate';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  return withStaff(request, async (staff) => {
    const b = await readJson(request);
    const rx = await createPrescription(
      { email: staff.email, name: staff.account.name || staff.email },
      { patientId: id(b.patientId, 'patient'), assessmentId: optionalId(b.assessmentId, 'assessment'), items: b.items, diagnosis: b.diagnosis, notes: b.notes, language: b.language },
    );
    return json({ prescription: rx }, 201);
  });
}
