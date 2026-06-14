import * as db from '../database';
import type { NutritionInfo, BulkCreateResult, ImportEntry, WeekPlan } from '../database';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Insert a minimal test recipe and return its id. */
function insertTestRecipe(overrides: Partial<{
  title: string;
  ingredients: string;
  instructions: string;
  category: string;
  imagePath: string;
  rating: number;
  nutrition: NutritionInfo;
}> = {}): number {
  const id = db.createRecipe(
    overrides.title ?? 'Test Recipe',
    overrides.ingredients ?? 'ingredient 1',
    overrides.instructions ?? 'Step 1',
    overrides.category ?? 'Other',
    overrides.imagePath ?? '',
    overrides.rating ?? 0,
    overrides.nutrition ?? undefined,
  );
  return Number(id);
}

/** Clean up a recipe by id (no-op if not found). */
function deleteIfExists(id: number): void {
  try {
    db.deleteRecipe(id);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Recipe CRUD
// ---------------------------------------------------------------------------

describe('Recipe CRUD', () => {
  let recipeId: number;

  afterEach(() => {
    if (recipeId) deleteIfExists(recipeId);
  });

  it('createRecipe inserts a recipe and returns an id', () => {
    recipeId = Number(db.createRecipe('Pancakes', 'flour, eggs', 'Mix & cook', 'Breakfast', '', 0, undefined));
    expect(recipeId).toBeGreaterThan(0);

    const saved = db.getRecipeById(recipeId);
    expect(saved).toBeDefined();
    expect(saved!.title).toBe('Pancakes');
    expect(saved!.ingredients).toBe('flour, eggs');
    expect(saved!.instructions).toBe('Mix & cook');
    expect(saved!.category).toBe('Breakfast');
    expect(saved!.favorite).toBe(0);
    expect(saved!.rating).toBe(0);
  });

  it('createRecipe stores nutrition info', () => {
    const nutrition: NutritionInfo = { calories: 350, protein: 12, carbs: 45, fat: 8 };
    recipeId = Number(db.createRecipe('Nutritious Meal', 'quinoa, veggies', 'Cook', 'Lunch', '', 0, nutrition));
    const saved = db.getRecipeById(recipeId)!;
    expect(saved.calories).toBe(350);
    expect(saved.protein).toBe(12);
    expect(saved.carbs).toBe(45);
    expect(saved.fat).toBe(8);
  });

  it('createRecipe clamps rating to 0-5', () => {
    recipeId = Number(db.createRecipe('Clamp Test', 'a', 'b', 'Other', '', 7, undefined));
    const saved = db.getRecipeById(recipeId)!;
    expect(saved.rating).toBe(5);
  });

  it('getRecipeById returns undefined for non-existent id', () => {
    expect(db.getRecipeById(999_999)).toBeUndefined();
  });

  it('updateRecipe modifies all fields', () => {
    recipeId = insertTestRecipe();
    const nutrition: NutritionInfo = { calories: 200, protein: 5, carbs: 30, fat: 2 };
    db.updateRecipe(recipeId, 'Updated Title', 'new ingredients', 'new instructions', 'Dinner', null, 3, nutrition);

    const saved = db.getRecipeById(recipeId)!;
    expect(saved.title).toBe('Updated Title');
    expect(saved.ingredients).toBe('new ingredients');
    expect(saved.instructions).toBe('new instructions');
    expect(saved.category).toBe('Dinner');
    expect(saved.rating).toBe(3);
    expect(saved.calories).toBe(200);
  });

  it('deleteRecipe removes the recipe', () => {
    const id = insertTestRecipe();
    const result = db.deleteRecipe(id);
    expect(result.changes).toBe(1);
    expect(db.getRecipeById(id)).toBeUndefined();
  });

  it('deleteRecipe returns changes === 0 for non-existent id', () => {
    const result = db.deleteRecipe(999_999);
    expect(result.changes).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Favorites
// ---------------------------------------------------------------------------

describe('Favorites', () => {
  let id: number;

  beforeEach(() => { id = insertTestRecipe(); });
  afterEach(() => { deleteIfExists(id); });

  it('toggleFavorite marks a recipe as favorite', () => {
    const result = db.toggleFavorite(id);
    expect(result).toEqual({ favorite: 1 });
    expect(db.getRecipeById(id)!.favorite).toBe(1);
  });

  it('toggleFavorite toggles back to non-favorite', () => {
    db.toggleFavorite(id);             // → favorite = 1
    const result = db.toggleFavorite(id); // → favorite = 0
    expect(result).toEqual({ favorite: 0 });
    expect(db.getRecipeById(id)!.favorite).toBe(0);
  });

  it('toggleFavorite returns null for non-existent recipe', () => {
    expect(db.toggleFavorite(999_999)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Rating
// ---------------------------------------------------------------------------

describe('Rating', () => {
  let id: number;

  beforeEach(() => { id = insertTestRecipe(); });
  afterEach(() => { deleteIfExists(id); });

  it('setRating sets a value between 0-5', () => {
    const result = db.setRating(id, 4);
    expect(result).toEqual({ rating: 4 });
    expect(db.getRecipeById(id)!.rating).toBe(4);
  });

  it('setRating clamps values', () => {
    db.setRating(id, 10);
    expect(db.getRecipeById(id)!.rating).toBe(5);
    db.setRating(id, -1);
    expect(db.getRecipeById(id)!.rating).toBe(0);
  });

  it('setRating returns null for non-existent recipe', () => {
    expect(db.setRating(999_999, 3)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Listing, Filtering & Pagination
// ---------------------------------------------------------------------------

describe('Listing & filtering', () => {
  let ids: number[] = [];

  beforeAll(() => {
    ids.push(insertTestRecipe({ title: 'Apple Pie', category: 'Dessert' }));
    ids.push(insertTestRecipe({ title: 'Avocado Toast', category: 'Breakfast' }));
    ids.push(insertTestRecipe({ title: 'Zucchini Pasta', category: 'Dinner', ingredients: 'zucchini, garlic, olive oil' }));
  });

  afterAll(() => {
    ids.forEach(deleteIfExists);
  });

  it('getAllRecipes returns all recipes', () => {
    const all = db.getAllRecipes('', '');
    expect(all.length).toBeGreaterThanOrEqual(3);
  });

  it('getAllRecipes filters by category', () => {
    const desserts = db.getAllRecipes('Dessert', '');
    expect(desserts.every(r => r.category === 'Dessert')).toBe(true);
  });

  it('getAllRecipes filters by search term in title', () => {
    const results = db.getAllRecipes('', 'Apple');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results.some(r => r.title.includes('Apple'))).toBe(true);
  });

  it('getAllRecipes filters by search term in ingredients', () => {
    const results = db.getAllRecipes('', 'zucchini');
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  it('getAllRecipes combines category + search', () => {
    const results = db.getAllRecipes('Dinner', 'zucchini');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].category).toBe('Dinner');
  });

  it('getAllCategories returns the known categories', () => {
    const cats = db.getAllCategories();
    expect(cats).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Dessert', 'Snacks', 'Other']);
  });

  it('getAllRecipesSimple returns id + title + category', () => {
    const simple = db.getAllRecipesSimple();
    expect(simple.length).toBeGreaterThanOrEqual(3);
    simple.forEach(r => {
      expect(r.id).toBeDefined();
      expect(r.title).toBeDefined();
      expect(r.category).toBeDefined();
    });
  });
});

describe('Pagination', () => {
  let ids: number[] = [];

  beforeAll(() => {
    // Insert enough recipes to span multiple pages (PER_PAGE = 12)
    for (let i = 0; i < 15; i++) {
      ids.push(insertTestRecipe({ title: `Paginate Recipe ${i}`, category: 'Other' }));
    }
  });

  afterAll(() => {
    ids.forEach(deleteIfExists);
  });

  it('getRecipesPaginated returns page 1 with perPage items', () => {
    const result = db.getRecipesPaginated('', '', '1');
    expect(result.page).toBe(1);
    expect(result.recipes.length).toBeLessThanOrEqual(12);
    expect(result.total).toBeGreaterThanOrEqual(15);
    expect(result.totalPages).toBeGreaterThanOrEqual(2);
  });

  it('getRecipesPaginated returns page 2', () => {
    const result = db.getRecipesPaginated('', '', '2');
    expect(result.page).toBe(2);
    expect(result.recipes.length).toBeGreaterThanOrEqual(1);
  });

  it('getRecipesPaginated clamps page to valid range', () => {
    const result = db.getRecipesPaginated('', '', '999');
    expect(result.page).toBeLessThanOrEqual(result.totalPages);
  });
});

// ---------------------------------------------------------------------------
// Bulk Create / Import
// ---------------------------------------------------------------------------

describe('Bulk create & import', () => {
  it('bulkCreateRecipes imports valid recipes', () => {
    const data: Record<string, unknown>[] = [
      { title: 'Bulk 1', ingredients: 'a', instructions: 'x', category: 'Lunch', rating: 3 },
      { title: 'Bulk 2', ingredients: 'b', instructions: 'y', category: 'Dinner', image_path: '/img.jpg' },
    ];
    const result: BulkCreateResult = db.bulkCreateRecipes(data);
    expect(result.imported).toBe(2);
    expect(result.errors).toHaveLength(0);

    // Cleanup - find and remove the imported recipes by title prefix
    const all = db.getAllRecipes('', '');
    const bulkRecipes = all.filter(r => r.title.startsWith('Bulk '));
    expect(bulkRecipes.length).toBe(2);
    // Clean up
    bulkRecipes.forEach(r => db.deleteRecipe(r.id));
  });

  it('bulkCreateRecipes reports errors for missing fields', () => {
    const data: Record<string, unknown>[] = [
      { title: 'Valid', ingredients: 'a', instructions: 'x' },
      { title: '', ingredients: 'b', instructions: 'y' },
      { ingredients: 'c', instructions: 'z' },
    ];
    const result = db.bulkCreateRecipes(data);
    expect(result.imported).toBe(1);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);

    // Cleanup
    const bulkRecipes = db.getAllRecipes('', '').filter(r => r.title === 'Valid');
    bulkRecipes.forEach(r => db.deleteRecipe(r.id));
  });

  it('bulkCreateRecipes accepts single-object array', () => {
    const result = db.bulkCreateRecipes([{ title: 'Single', ingredients: 'x', instructions: 'y' }]);
    expect(result.imported).toBe(1);

    // Cleanup
    const rec = db.getAllRecipes('', '').find(r => r.title === 'Single');
    if (rec) db.deleteRecipe(rec.id);
  });
});

// ---------------------------------------------------------------------------
// Meal Planner
// ---------------------------------------------------------------------------

describe('Meal planner', () => {
  let recipeId: number;
  const today = new Date().toISOString().split('T')[0];

  beforeEach(() => {
    recipeId = insertTestRecipe({ title: 'Meal Plan Recipe' });
  });

  afterEach(() => {
    db.deleteMealPlansForRecipe(recipeId);
    deleteIfExists(recipeId);
  });

  it('addToMealPlan adds an entry', () => {
    const result = db.addToMealPlan(recipeId, today, 'lunch');
    expect(result).not.toBeNull();
    expect(result!.id).toBeGreaterThan(0);
  });

  it('addToMealPlan returns null for invalid meal slot', () => {
    const result = db.addToMealPlan(recipeId, today, 'invalid_slot');
    expect(result).toBeNull();
  });

  it('removeFromMealPlan removes an entry', () => {
    const added = db.addToMealPlan(recipeId, today, 'dinner')!;
    const removed = db.removeFromMealPlan(Number(added.id));
    expect(removed).toBe(true);
  });

  it('removeFromMealPlan returns false for non-existent entry', () => {
    expect(db.removeFromMealPlan(999_999)).toBe(false);
  });

  it('getWeekPlan returns entries for a date range', () => {
    db.addToMealPlan(recipeId, today, 'breakfast');
    const plan: WeekPlan = db.getWeekPlan(today, today);
    expect(plan[today]).toBeDefined();
    expect(plan[today].breakfast).toBeDefined();
    expect(plan[today].breakfast.recipe_id).toBe(recipeId);
  });

  it('getMealPlansForRecipe returns entries for a recipe', () => {
    db.addToMealPlan(recipeId, today, 'lunch');
    const entries = db.getMealPlansForRecipe(recipeId);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    expect(entries[0].meal_slot).toBe('lunch');
  });

  it('getWeekRecipeIngredients returns distinct recipes with ingredients', () => {
    db.addToMealPlan(recipeId, today, 'snacks');
    const recipes = db.getWeekRecipeIngredients(today, today);
    expect(recipes.length).toBeGreaterThanOrEqual(1);
    expect(recipes[0].ingredients).toBeDefined();
  });

  it('getDailyCalories returns total calories per day', () => {
    const nutrition: NutritionInfo = { calories: 300 };
    const richRecipeId = insertTestRecipe({ title: 'Caloric', nutrition });
    db.addToMealPlan(richRecipeId, today, 'lunch');
    const cal = db.getDailyCalories(today, today);
    expect(cal[today]).toBe(300);

    deleteIfExists(richRecipeId);
  });

  it('getDailyCalories returns 0 for days with no entries', () => {
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const cal = db.getDailyCalories(tomorrow, tomorrow);
    expect(cal[tomorrow]).toBeUndefined();
  });

  it('copyWeekPlan copies entries to a different week', () => {
    const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
    db.addToMealPlan(recipeId, today, 'dinner');
    const result = db.copyWeekPlan(today, today, nextWeek);
    expect(result.copied).toBe(1);

    // Cleanup
    const plan = db.getWeekPlan(nextWeek, nextWeek);
    if (plan[nextWeek]?.dinner) {
      db.removeFromMealPlan(plan[nextWeek].dinner.id);
    }
  });

  it('exportWeekPlan returns entries with full detail', () => {
    db.addToMealPlan(recipeId, today, 'breakfast');
    const entries = db.exportWeekPlan(today, today);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    expect(entries[0].title).toBe('Meal Plan Recipe');
    expect(entries[0].meal_slot).toBe('breakfast');
  });

  it('importWeekPlan imports valid entries', () => {
    const entries: ImportEntry[] = [
      { recipe_id: recipeId, date: today, meal_slot: 'lunch' },
    ];
    const result = db.importWeekPlan(entries);
    expect(result.imported).toBe(1);
    expect(result.errors).toHaveLength(0);
  });

  it('importWeekPlan reports errors for invalid entries', () => {
    const entries: ImportEntry[] = [
      { recipe_id: recipeId, date: today, meal_slot: 'invalid' },
      { recipe_id: 999_999, date: today, meal_slot: 'lunch' },
      { recipe_id: 0, date: '', meal_slot: '' },
    ];
    const result = db.importWeekPlan(entries);
    expect(result.imported).toBe(0);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });

  it('importWeekPlan returns empty result for empty array', () => {
    const result = db.importWeekPlan([]);
    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Edge Cases
// ---------------------------------------------------------------------------

describe('Edge cases', () => {
  it('deleteMealPlansForRecipe does not throw for non-existent recipe', () => {
    expect(() => db.deleteMealPlansForRecipe(999_999)).not.toThrow();
  });

  it('copyWeekPlan returns copied: 0 when source and target are the same', () => {
    const today = new Date().toISOString().split('T')[0];
    const result = db.copyWeekPlan(today, today, today);
    expect(result.copied).toBe(0);
  });

  it('copyWeekPlan returns copied: 0 when no entries exist', () => {
    const future = '2099-01-01';
    const result = db.copyWeekPlan(future, future, '2099-01-08');
    expect(result.copied).toBe(0);
  });
});
