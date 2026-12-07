import { NextRequest, NextResponse } from 'next/server';
import { getSession, setSessionCookie } from '@/lib/auth';
import { getUserById, updateUserAvatar, clearUserAvatar, toSessionUser } from '@/lib/db';
import { writeFile, mkdir, unlink } from 'fs/promises';
import path from 'path';

const AVATARS_DIR = () => path.join(process.cwd(), 'data', 'avatars');

const MAX_AVATAR = 2 * 1024 * 1024;

/** Extensión según los primeros bytes del archivo; null si no es una imagen admitida */
function formatoImagen(b: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  return null;
}

async function deleteAvatarFile(avatarUrl: string) {
  try {
    await unlink(path.join(AVATARS_DIR(), path.basename(avatarUrl)));
  } catch { /* file may not exist */ }
}

async function refreshSession(userId: number) {
  const user = getUserById(userId);
  if (user) {
    await setSessionCookie(toSessionUser(user));
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const formData = await request.formData();
  const file = formData.get('avatar') as File | null;
  if (!file) return NextResponse.json({ error: 'No se envió archivo' }, { status: 400 });

  if (file.size > MAX_AVATAR) return NextResponse.json({ error: 'La imagen no puede pasar de 2 MB' }, { status: 400 });
  const datos = Buffer.from(await file.arrayBuffer());
  // El formato se decide por el contenido, no por el nombre del archivo
  const ext = formatoImagen(datos);
  if (!ext) return NextResponse.json({ error: 'Formato no soportado: usa JPG, PNG, WebP o GIF' }, { status: 400 });

  const currentUser = getUserById(session.id);

  await mkdir(AVATARS_DIR(), { recursive: true });

  const filename = `user-${session.id}.${ext}`;
  await writeFile(path.join(AVATARS_DIR(), filename), datos);

  // Delete old file if extension changed
  if (currentUser?.avatar_url && path.basename(currentUser.avatar_url) !== filename) {
    await deleteAvatarFile(currentUser.avatar_url);
  }

  updateUserAvatar(session.id, `/api/avatars/${filename}`);
  await refreshSession(session.id);

  return NextResponse.json({ ok: true, avatarUrl: `/api/avatars/${filename}` });
}

export async function DELETE() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const user = getUserById(session.id);
  if (user?.avatar_url) {
    await deleteAvatarFile(user.avatar_url);
  }

  clearUserAvatar(session.id);
  await refreshSession(session.id);

  return NextResponse.json({ ok: true });
}
