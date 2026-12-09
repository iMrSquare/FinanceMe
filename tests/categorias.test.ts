import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, createPersonalGastoMes, createCategoria, fusionarCategoria, CategoriaDesconocidaError, idAmbito } from '@/lib/db';
import { guardarRegla, validarRegla } from '@/lib/reglas';
import { crearUsuario, fijarHoy } from './fixtures';

describe('categorías cerradas', () => {
  let a: { userId: number };
  beforeAll(() => {
    fijarHoy();
    a = crearUsuario('cats');
    createCategoria(a, 'Comida', '#ff0000');
  });
  const n = () => (getDb().prepare('SELECT COUNT(*) AS n FROM categorias WHERE ambito_id = ?').get(idAmbito(a)) as { n: number }).n;

  it('apuntar con una categoría que no existe da error con las válidas, y no la crea', () => {
    const antes = n();
    expect(() => createPersonalGastoMes(a.userId, 2026, 5, { concepto: 'Pan', importe: 2, categoria: 'Panadería', banco: null, fecha: '2026-05-02', comentario: null }))
      .toThrow(CategoriaDesconocidaError);
    expect(() => createPersonalGastoMes(a.userId, 2026, 5, { concepto: 'Pan', importe: 2, categoria: 'Panadería', banco: null, fecha: '2026-05-02', comentario: null }))
      .toThrow('La categoría «Panadería» no existe. Categorías: Comida');
    expect(n()).toBe(antes);
    // Sin distinguir mayúsculas, la que existe vale
    expect(createPersonalGastoMes(a.userId, 2026, 5, { concepto: 'Pan', importe: 2, categoria: 'comida', banco: null, fecha: '2026-05-02', comentario: null })).toBeGreaterThan(0);
  });
});

describe('fusionar categorías', () => {
  it('mueve movimientos, presupuestos (sumando), reglas y Previsto a la otra y la borra', () => {
    fijarHoy();
    const a = crearUsuario('fusion');
    const db = getDb();
    const amb = idAmbito(a);
    const super_ = createCategoria(a, 'Super', '#111111');
    const comida = createCategoria(a, 'Comida', '#222222');
    const gasto = (concepto: string, importe: number, categoria: string) =>
      createPersonalGastoMes(a.userId, 2026, 5, { concepto, importe, categoria, banco: null, fecha: '2026-05-04', comentario: null });
    gasto('Mercadona', 40, 'Super'); gasto('Lidl', 25, 'Super'); gasto('Restaurante', 30, 'Comida');
    db.prepare('INSERT INTO presupuestos (ambito_id, anio, mes, categoria_id, importe) VALUES (?, 2026, 5, ?, 100), (?, 2026, 5, ?, 150), (?, 2026, 6, ?, 80)')
      .run(amb, super_, amb, comida, amb, super_);
    const regla = validarRegla(a, { texto: 'mercadona', accion: 'gasto', categoria_id: super_ });
    if (typeof regla === 'string') throw new Error(regla);
    const reglaId = guardarRegla(a, regla);
    db.prepare("INSERT INTO plan (ambito_id, tipo, concepto, importe, categoria_id) VALUES (?, 'gasto', 'Compra', 300, ?)").run(amb, super_);

    const r = fusionarCategoria(a, super_, comida);
    expect(r).toEqual({ movimientos: 2, presupuestos: 2, reglas: 1, plan: 1 });
    expect(db.prepare('SELECT 1 FROM categorias WHERE id = ?').get(super_)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n, SUM(importe) AS s FROM movimientos WHERE ambito_id = ? AND categoria_id = ?').get(amb, comida)).toEqual({ n: 3, s: 95 });
    expect(db.prepare('SELECT mes, importe FROM presupuestos WHERE ambito_id = ? AND categoria_id = ? ORDER BY mes').all(amb, comida)).toEqual([{ mes: 5, importe: 250 }, { mes: 6, importe: 80 }]);
    expect(db.prepare('SELECT categoria_id FROM reglas WHERE id = ?').get(reglaId)).toEqual({ categoria_id: comida });
    expect(fusionarCategoria(a, comida, comida)).toBe('Elige otra categoría');
  });
});
