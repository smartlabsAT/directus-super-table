# Super Layout Table Extension for Directus

![Version](https://img.shields.io/github/v/release/smartlabsAT/directus-super-table)
![License](https://img.shields.io/badge/license-MIT-green)
![npm downloads](https://img.shields.io/npm/dt/directus-extension-super-table)
![Quality Checks](https://github.com/smartlabsAT/directus-super-table/workflows/Quality%20Checks/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue)
![ESLint](https://img.shields.io/badge/ESLint-0%20errors-brightgreen)
![Prettier](https://img.shields.io/badge/code%20style-prettier-ff69b4)
![Directus](https://img.shields.io/badge/Directus-v11.10+-00B896)

A powerful and feature-rich table layout extension for Directus 11.10+ and 12 that enhances the default table view with advanced functionality including inline editing, quick filters, shareable saved views, and custom cell rendering.


![Super Table Demo](https://raw.githubusercontent.com/smartlabsAT/directus-super-table/main/demo/super-table-demo.gif)

See [CHANGELOG.md](./CHANGELOG.md) for version history.

## 🌟 Top Features

### 🌍 Multi-Language Translations
Display and edit translations in multiple languages simultaneously as separate columns. Perfect for managing multilingual content with ease.

### ✏️ Column Renaming
Rename table columns on-the-fly without changing the underlying field names. Create user-friendly labels for better readability.

### 🎨 Quick Filters with Colors & Icons
Create custom filter buttons with personalized colors and icons for instant data filtering. Visual organization at its best.

### 🔖 Saved & Shared Views
Save the current table view (columns, filters, sort, search) as a native bookmark — and, as an admin, share it with **specific roles and/or users** in one step (or with everyone). Recipients get the exact same view in their own navigation.

### 🔍 Global Table Search
Powerful search functionality across all table fields, including nested relations and translations. Find anything, anywhere in your data.

### 👁️ View & Edit Mode
Switch seamlessly between read-only view mode and interactive edit mode. Control when and how users can modify data.

### 🖼️ Advanced Image Display & Selection
Smart image handling with an enlarged hover preview, proper aspect ratios, and a built-in file browser for selecting media files directly from table cells.

### 🔄 Deep Duplication
Duplicate items with all their relationships and translations. Perfect for creating variations of complex data structures.

### 🧩 Many-to-Any (M2A) Display
Render polymorphic Many-to-Any relationships directly in the table — built straight from the native field picker or by hand. Use `{{item:<collection>.<field>}}` for a target's fields (nested chains like `{{item:partners_catalog.catalog_id.title}}` work), `{{collection}}` for the discriminator, and bare tokens like `{{code}}` for parent-row fields. Each junction row resolves against its own target collection.



### Display Features
- **Custom Cell Rendering** - Specialized display for different field types
- **Relationship Support** - Handle M2O, O2M, M2M, M2A relationships with deep data access
- **Image Preview** - Inline image display with an enlarged hover preview and file browser
- **Tag Support** - Automatic detection and display of tag fields as visual chips with inline popover editor for adding/removing tags
- **Status Indicators** - Visual representation of boolean and select fields
- **Translation Support** - Display multiple language translations as separate columns
- **Column Alignment** - Configurable text alignment per column (left, center, right)

### Performance
- **Native Pagination** - Server-side pagination with selectable page sizes (25, 50, 100, 250, 500, 1000; default 25)
- **Separate Count Query** - Item count is fetched independently so the table still renders when the count query is restricted by permissions


## Installation

For detailed information about installing extensions in Directus, see the [official documentation](https://directus.io/docs/self-hosting/including-extensions).

### Via Package Manager (Recommended)

Install the extension using your preferred package manager:

```bash
# Using pnpm
pnpm add directus-extension-super-table

# Using npm
npm install directus-extension-super-table

# Using yarn
yarn add directus-extension-super-table
```

After installation, restart Directus to load the extension:

```bash
# If using Docker
docker-compose restart directus

# If running locally
npx directus start
```

### From Source

1. Clone or download the extension to your Directus extensions folder:
   ```bash
   cd /path/to/directus/extensions
   git clone https://github.com/smartlabsAT/directus-super-table.git
   ```

2. Install dependencies:
   ```bash
   cd directus-super-table
   pnpm install  # or npm install
   ```

3. Build the extension:
   ```bash
   pnpm build  # or npm run build
   ```

4. Restart Directus to load the extension

### Configuration

1. Open a collection in the Directus Content module
2. Open the layout dropdown in the sidebar
3. Select **"Super Table"** as the layout
4. Configure the layout options in the **Layout Options** sidebar panel

## Usage Guide

### Quick Filters
Quick Filters provide fast access to frequently used filter combinations:

1. **Creating a Filter**: Click the "+" button in the Quick Filters section
2. **Configure Filter**: Set field, operator, and value
3. **Save Filter**: Give it a name and optional color
4. **Using Filters**: Click filter buttons to toggle them on/off
5. **Filter States**: 
   - Gray (OFF) - Filter not applied
   - Blue (Active) - Filter applied with visual indicators

### Inline Editing
Edit data directly in the table without opening a separate form:

1. **Entering Edit Mode**: Enable "Edit Mode" in the **Layout Options** sidebar (or the edit toggle in the table header), then click an editable cell
2. **Editor Types**:
   - Text fields: Simple input or WYSIWYG editor
   - Boolean: Checkbox toggle
   - Select: Dropdown menu
   - Date/Time: Full date picker with calendar
   - Color: Color picker with alignment support
   - Images (`file-image`/`image`): File browser with larger previews
3. **Unified Header Actions**:
   - Save/Cancel buttons in the popover header for all field types
   - Consistent UI across all editors
   - Icon-only buttons matching native Directus style
4. **Saving**: Click save button (✓) or press Enter
5. **Canceling**: Click cancel button (✗) or press Escape

#### Editing relational fields
In edit mode, a click on an eligible relational cell (many-to-one including single files,
one-to-many, many-to-many, files, many-to-any) opens Directus' own item drawer showing
only that field, with the field's configured interface. Saving sends one `PATCH` with just
that field; the table then reloads (an active filter can hide the changed row). Cancelling
sends no `PATCH` for the field; with unsaved changes Directus asks before discarding.

**Names instead of ids in the drawer:** the drawer uses the same field interface as the item
page, not the table's column display. If it lists only ids, set a display template on the
related collection (Settings > Data Model > the collection > Display Template, e.g.
`{{name}}`); for many-to-any, set it on every target collection. This applies to the built-in
relation lists and the many-to-one dropdown:
- For many-to-one, one-to-many, many-to-many and files, a display template in the field's
  interface options takes precedence.
- Many-to-many and files check the junction collection's template before the related
  collection's.
- A one-to-many or many-to-many interface with the Table layout shows the columns chosen in
  its interface options instead.

Eligible top-level relations open the drawer. Existing inline editors keep precedence
(e.g. a foreign key without a relational `special` flag and with a plain `input` interface
stays inline). Audit and read-only fields are excluded, also for admins (e.g.
`user_created`). Unreadable columns are hidden. The field needs update permission; row-level
update rules are enforced by the API, so such a row cannot be changed. Rows whose primary
key is `0`, empty or `+` do not open the drawer.

Fields with `meta.hidden` do not open the drawer. A field hidden by a condition on some rows
can still open an empty drawer (limitation). Fields whose name contains `password`, `secret`,
`token`, `key`, `hash` or `salt` (this also catches e.g. `keywords`), and the read-only names
`id`, `date_created`, `date_updated`, `user_created` and `user_updated`, do not open the drawer.

Not in the drawer: translations, nested columns such as `author.name`, image fields (they
keep the inline image editor), the polymorphic `item` field of a many-to-any junction
collection, and the draft view of a versioned collection on Directus 12 (the table shows
main items only).

**Save errors** follow exactly two paths:
- A recognised rejection of the write shows `Save failed` with the error message. The
  drawer reopens with your change only if no newer drawer was opened and the target is
  still editable; otherwise you only get the notification.
- Every other outcome (any other 400 such as an unknown code or an error from a read hook,
  5xx, gateway errors, network errors, timeouts) shows `Save not confirmed`: "The server
  did not confirm the change. It may or may not have been saved; check the value before
  trying again." The table reloads and does not reopen the drawer. It never retries the
  `PATCH` automatically.

**Limits**
- Cancelling cannot undo actions the interface has already performed, e.g. permanent
  delete in block interfaces.
- A reopen after a rejected save relies on standard Directus error payloads. A blocking
  flow or hook on the item read after a committed write (a custom hook, a flow's "throw
  error" operation, or a condition on an operation result) can raise a write-rejection code
  that looks like a real rejection. Saving the reopened drawer again could then repeat a
  create.
- In Directus 12.7 collaboration mode with one participant, the drawer shows no discard
  prompt (host behaviour).

### Column Management
Customize which columns are displayed and how:

1. **Add Columns**: Click "+" button in the table header
2. **Remove Columns**: Use column selector to hide columns
3. **Rename Columns**: Right-click header and select "Rename"
4. **Reorder Columns**: Drag column headers to reorder
5. **Resize Columns**: Drag column borders to resize

### Column Displays
Override how a column renders by attaching a display template, configured in the
sidebar under **Layout Options → Column Displays**:

1. **Add a display**: Click "Add Column Display", pick a column, and enter a template
2. **Edit / Remove**: Click an existing entry to edit it, or the ✗ icon to remove it
3. **Templates** use the `{{ field }}` mustache syntax and may reference related fields

#### Many-to-Any (M2A) templates
M2A fields are polymorphic — each junction row points at one of several target
collections. Build the template straight from the **native field picker** (it now
resolves correctly), or write tokens by hand. Tokens resolve per junction row; on a
name clash the most specific (deepest) match wins:

- `{{item:<collection>.<field>}}` — a field on a specific target collection;
  nested paths work, e.g. `{{item:partners_catalog.catalog_id.title}}` (M2A → M2O → value)
- `{{collection}}` — the name of the row's target collection (the discriminator)
- The field-key-prefixed forms the picker emits also work, e.g.
  `{{treatment.collection}}`, `{{treatment.item:service.name}}`, or a junction
  column like `{{treatment.sort}}`
- `{{<parentField>}}` — a bare token reads a field on the parent row, e.g.
  `{{code}}` shows the order's own code next to each item
- **Deep paths through the target work too**, including a `translations`
  relation stored inside the target: `{{item:service.translations.label}}`.
  Add a `:lang` suffix to choose the language (`…translations.label:de-DE`);
  without it the current user's language is used. The `:lang` suffix is
  honored on M2A `item:` tokens only; on other relational columns it is not
  interpreted (and an invalid path is dropped rather than sent to the API).

Each junction row only resolves the item token whose `<collection>` matches its own
target, so a template can cover every allowed collection at once:

```
{{collection}}: {{item:partners_catalog.name}} {{item:service.name}}
```

The editor shows the allowed collections and an example for the selected field.

### Bookmarks
Save table configurations for quick access:

1. **Save Bookmark**: Configure table, then click bookmark icon → "Save Current"
2. **Load Bookmark**: Select from bookmark dropdown
3. **Update Bookmark**: Load bookmark, make changes, save with same name
4. **Delete Bookmark**: Right-click bookmark and select delete

### Shared Views (Save & Share)
Save the current view and choose who can see it:

1. **Save view**: Click the **Save view** button in the header → name it, optionally pick an icon/color, and choose a scope.
2. **Scopes**: **Just me** (personal), **Everyone** (global), or **Specific targets** (admins only) — select any number of **roles** and/or **users** to share with.
3. **Re-saving** the same name updates the shared view in place (no duplicates).
4. **Visibility**: each recipient sees the shared view once in their own bookmark navigation. Non-admins only ever see the "Just me" option.

## Project Structure

```
super-layout-table/
├── index.ts                          # Extension entry point (defineLayout)
├── src/
│   ├── super-table.vue               # Main layout component
│   ├── options.vue                   # Sidebar layout options
│   ├── actions.vue                   # Row/bulk actions component
│   ├── components/
│   │   ├── InlineEditPopover.vue     # Inline editor popover
│   │   ├── QuickFilters.vue          # Quick filter management
│   │   ├── ColumnDisplaysSection.vue # Column-display list + editor
│   │   ├── ColumnDisplayEditor.vue   # Single column-display form
│   │   ├── EditableCellRelational.vue# Relational/M2A cell rendering
│   │   └── CellRenderers/            # Custom cell renderers (image, select, …)
│   ├── composables/
│   │   ├── api.ts                    # API operations (useTableApi)
│   │   ├── useAliasFields.ts         # Field aliasing logic
│   │   ├── useColumnDisplays.ts      # Column-display override CRUD
│   │   └── …                         # pagination, sort, permissions, translations
│   └── utils/
│       ├── adjustFieldsForDisplays.ts# Display field expansion (incl. M2A)
│       ├── displayHeuristics.ts      # Template tokenising + relation helpers
│       ├── resolveM2ARelation.ts     # M2A junction-shape resolver
│       └── getDefaultDisplayForType.ts# Default display mapping
├── tests/                            # Vitest unit tests
├── package.json                      # Package configuration
├── tsconfig.json                     # TypeScript configuration
└── README.md                         # This file
```

## Development

### Prerequisites
- Node.js 22.22.2+ or 24.15+ for development tooling (CI runs on 22.x and 24.x)
- pnpm package manager
- Directus 11.10+ and 12 (verified on 11.11.0 and 12.7.0)

### Setup Development Environment
```bash
# Install dependencies
pnpm install

# Start development build with watch mode
pnpm dev

# Build for production
pnpm build

# Run linter
pnpm lint

# Type checking
pnpm type-check

# Run all quality checks
pnpm quality

# Fix linting issues
pnpm lint:fix

# Format code
pnpm format
```

## 🚀 GitHub Actions & CI/CD

This extension includes comprehensive GitHub Actions workflows for maintaining code quality:

### Automated Quality Checks
Every push and pull request triggers automated quality validation:

- **TypeScript Type Checking** - Ensures type safety across the codebase
- **ESLint** - Enforces code quality standards (0 errors, 0 warnings)
- **Prettier** - Validates consistent code formatting
- **Build Validation** - Confirms the extension builds successfully

### Workflow Files

```
.github/workflows/
├── ci.yml              # CI/CD pipeline (build, test, quality on Node 22.x & 24.x)
├── quality-checks.yml  # Type-check, lint, format, build (push/PR)
├── test.yml            # Vitest unit tests
├── pr-checks.yml       # PR-specific checks with auto-comments
├── release.yml         # Automated release creation on version tags
└── badges.yml          # Status badge updates
```

### Running Locally
You can run the same checks locally before pushing:

```bash
# Run all quality checks at once
pnpm run quality

# Individual checks
pnpm run type-check    # TypeScript validation
pnpm run lint          # ESLint checks
pnpm run format:check  # Prettier validation
pnpm run build         # Build test
```

### Pull Request Workflow
1. Create your feature branch
2. Make your changes
3. Run `pnpm run quality` locally
4. Push to GitHub
5. GitHub Actions will automatically validate your code
6. PR will receive an automated quality report comment

### Layout Options
The layout persists these options (those marked *(sidebar)* have a control in the
**Layout Options** panel; the rest are set through table interactions):

```typescript
{
  showToolbar?: boolean;          // (sidebar) show the toolbar with actions
  editMode?: boolean;             // (sidebar) enable inline editing
  directBooleanToggle?: boolean;  // (sidebar, requires editMode) single-click boolean toggle
  languageCodeField?: string;     // (sidebar) language-code field for translations (default 'languages_code')
  customFieldNames?: Record<string, string>;                 // per-column header label overrides
  columnDisplays?: Record<string, { template: string; display?: string }>; // per-column display templates
  showSelect?: boolean;           // show row-selection checkboxes
  spacing?: 'compact' | 'cozy' | 'comfortable';              // row height
  align?: Record<string, 'left' | 'center' | 'right'>;       // per-column text alignment
  widths?: Record<string, number>;                           // per-column widths
  quickFilters?: QuickFilter[];   // saved quick filters
}
```

## API Reference

### Events
As a Directus layout, the component emits the standard layout sync events:

- `update:selection` - When item selection changes
- `update:layoutOptions` - When a layout option changes (column displays, edit mode, alignment, widths, …)
- `update:layoutQuery` - When the query changes (fields, sort, page, limit)
- `update:search` - When the search query changes

The `filter` prop is consumed read-only (filtering is driven by Directus), so no
`update:filter` event is emitted.

### Composables
Available composables for extension development:

- `useTableApi()` - API operations wrapper (fetch, count, update, delete, export)
- `useAliasFields()` - Field aliasing for complex queries
- `useColumnDisplays()` - Per-column display-template overrides

## Browser Support

- Chrome 90+
- Firefox 88+
- Safari 14+
- Edge 90+

## Contributing

Contributions are welcome! Please follow these guidelines:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add/update tests as needed
5. Submit a pull request

### Code Style
- Use TypeScript with explicit types
- Follow Vue 3 Composition API patterns
- Maintain consistent code formatting
- Add JSDoc comments for public APIs

## Troubleshooting

### Extension not loading
- Ensure the extension is in the correct directory
- Check Directus logs for errors
- Verify all dependencies are installed
- Try clearing browser cache

### Inline editing not working
- Make sure "Edit Mode" is enabled in the Layout Options sidebar
- Check field permissions in Directus (no update permission = read-only)
- Ensure fields are not configured as read-only
- Note: relational fields (M2O, O2M, M2M, M2A) are mostly drawer-edited: existing inline editors take precedence, other eligible relations open the item drawer (see "Editing relational fields")

### Performance issues
- Choose a smaller page size (the per-page selector defaults to 25)
- Check the browser console for errors

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for a detailed version history.

## License

MIT License - See LICENSE file for details

## Support

For issues, questions, or feature requests, please create an issue in the repository.

## Credits

Built for Directus 11.10+ and 12 by the community.
Special thanks to all contributors and testers.