using backend.Data;
using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Repository
{
    public class UnitRepository
    {
        private readonly AppDbContext _context;

        public UnitRepository(AppDbContext context)
        {
            _context = context;
        }

        public async Task<List<Unit>> GetAllAsync(bool? isActive = null)
        {
            var query = _context.Units.AsQueryable();

            if (isActive.HasValue)
            {
                query = query.Where(u => u.IsActive == isActive.Value);
            }

            return await query
                .OrderBy(u => u.Name)
                .ToListAsync();
        }

        public async Task<Unit?> GetByIdAsync(int id)
        {
            return await _context.Units
                .Include(u => u.Products)
                .FirstOrDefaultAsync(u => u.Id == id);
        }

        public async Task<Unit?> GetByCodeAsync(string code)
        {
            return await _context.Units
                .FirstOrDefaultAsync(u => u.Code == code);
        }

        public async Task<Unit> CreateAsync(Unit unit)
        {
            unit.CreatedAt = DateTime.UtcNow;
            unit.UpdatedAt = DateTime.UtcNow;

            _context.Units.Add(unit);
            await _context.SaveChangesAsync();

            return unit;
        }

        public async Task<Unit?> UpdateAsync(int id, Unit unitUpdate)
        {
            var existing = await _context.Units.FindAsync(id);
            if (existing == null) return null;

            existing.Code = unitUpdate.Code;
            existing.Name = unitUpdate.Name;
            existing.IsActive = unitUpdate.IsActive;
            existing.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            return existing;
        }

        public async Task<bool> DeleteAsync(int id)
        {
            var unit = await _context.Units
                .Include(u => u.Products)
                .FirstOrDefaultAsync(u => u.Id == id);

            if (unit == null) return false;

            if (!unit.IsActive) return true;
            unit.IsActive = false;
            unit.UpdatedAt = DateTime.UtcNow;

            _context.Units.Update(unit);

            await _context.SaveChangesAsync();
            return true;
        }

        public async Task<Dictionary<int, int>> GetProductCountByUnitAsync()
        {
            return await _context.Products
                .Where(p => p.UnitId.HasValue)
                .GroupBy(p => p.UnitId!.Value)
                .Select(g => new { UnitId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.UnitId, x => x.Count);
        }
    }
}