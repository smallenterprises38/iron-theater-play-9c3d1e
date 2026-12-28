// Generic 2D point index for objects with unique integer id and finite x/z.
// The caller must upsert after position changes and remove deleted entities.
// Exact circular results are ordered by id, independent of cell traversal.
export class SpatialGrid {
  constructor(cellSize = 12) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) throw new RangeError('Invalid cell size');
    this.cellSize = cellSize;
    this.cells = new Map();
    this.records = new Map();
  }

  _key(cx, cz) { return cx + ',' + cz; }
  _cell(value) { return Math.floor(value / this.cellSize); }

  clear() {
    this.cells.clear();
    this.records.clear();
  }

  get size() { return this.records.size; }

  remove(id) {
    const old = this.records.get(id);
    if (!old) return false;
    const bucket = this.cells.get(old.key);
    bucket.delete(id);
    if (bucket.size === 0) this.cells.delete(old.key);
    this.records.delete(id);
    return true;
  }

  upsert(entity) {
    const { id, x, z } = entity;
    if (!Number.isSafeInteger(id) || !Number.isFinite(x) || !Number.isFinite(z)) {
      throw new RangeError('Invalid spatial entity');
    }
    const key = this._key(this._cell(x), this._cell(z));
    let record = this.records.get(id);
    if (record && record.key !== key) {
      this.remove(id);
      record = undefined;
    }
    if (record) {
      record.entity = entity;
      record.x = x;
      record.z = z;
      return;
    }
    record = { key, entity, x, z };
    let bucket = this.cells.get(key);
    if (!bucket) this.cells.set(key, bucket = new Map());
    bucket.set(id, record);
    this.records.set(id, record);
  }

  rebuild(entities) {
    this.clear();
    for (const entity of entities) this.upsert(entity);
  }

  queryRadius(x, z, radius) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius < 0) {
      throw new RangeError('Invalid radius query');
    }
    const minX = this._cell(x - radius), maxX = this._cell(x + radius);
    const minZ = this._cell(z - radius), maxZ = this._cell(z + radius);
    const result = [];
    const visit = records => {
      for (const record of records) {
        const dx = record.x - x, dz = record.z - z;
        if (Math.hypot(dx, dz) <= radius) result.push(record.entity);
      }
    };
    // Avoid iterating a huge empty rectangle for large queries.
    if ((maxX - minX + 1) * (maxZ - minZ + 1) > this.cells.size * 2 ||
        ![minX, maxX, minZ, maxZ].every(Number.isSafeInteger)) {
      visit(this.records.values());
    } else {
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cz = minZ; cz <= maxZ; cz++) {
          const bucket = this.cells.get(this._key(cx, cz));
          if (bucket) visit(bucket.values());
        }
      }
    }
    return result.sort((a, b) => a.id - b.id);
  }
}
