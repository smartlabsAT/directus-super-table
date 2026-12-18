# Field Type Support Documentation

## Overview
This extension includes field type validation to prevent data corruption. Only tested and verified field types are enabled for inline editing. The approach is binary: fields are either fully editable or locked - no partial support.

## Fully Supported Field Types

### Text & String Fields
- ✅ `string` - Basic text input
- ✅ `text` - Multi-line text
- ✅ `input` - Standard input field
- ✅ `input-email` - Email input
- ✅ `input-url` - URL input
- ✅ `textarea` - Text area input
- ✅ `wysiwyg` - Rich text editor
- ✅ `input-rich-text-html` - HTML rich text
- ✅ `input-rich-text-md` - Markdown rich text

### Number Fields
- ✅ `integer` - Whole numbers
- ✅ `bigInteger` - Large whole numbers
- ✅ `float` - Decimal numbers
- ✅ `decimal` - Precise decimal numbers
- ✅ `input-number` - Number input interface
- ✅ `slider` - Slider interface

### Boolean & Selection
- ✅ `boolean` - True/false values
- ✅ `toggle` - Toggle switch
- ✅ `select-dropdown` - Dropdown selection
- ✅ `select-radio` - Radio button selection

### Image Fields (Custom Renderer)
- ✅ `file-image` - Image file selection with preview
- ✅ `image` - Image display and selection
- ✅ `select-color` - Color picker (with ColorCell)
- ✅ `color` - Color display

### Date/Time Fields (Issue #5 Fixed)
- ✅ `date` - Date picker with calendar
- ✅ `datetime` - Date and time picker
- ✅ `time` - Time picker
- ✅ `timestamp` - Timestamp with seconds

## Relational Fields (Drawer Editing)
Existing inline editors take precedence. Other eligible relations open the item drawer:
in edit mode an eligible cell opens Directus' own item drawer with only that field (rules in `src/utils/relationalDrawer.ts`).
Detection goes by the field's relation, not by interface name.

- ✅ Eligible top-level relations: many-to-one (`select-dropdown-m2o`, `file`),
  one-to-many (`list-o2m`), many-to-many (`list-m2m`, `files`), many-to-any (`list-m2a`)
  and custom interfaces on relational fields, including PDFs and multiple files
- Existing inline editors keep precedence (e.g. a foreign key without a relational
  `special` flag and with a plain `input` interface stays inline)
- Audit fields (e.g. `user_created`) and read-only fields are excluded, also for admins;
  the field needs update permission (row-level rules are enforced by the API); unreadable
  columns are hidden; rows with primary key `0`, empty or `+` do not open the drawer
- Hidden fields (`meta.hidden`) do not open the drawer; a field hidden by a condition on
  some rows can still open an empty drawer (limitation)
- Name guard: names containing `password`, `secret`, `token`, `key`, `hash` or `salt` (also
  e.g. `keywords`) and the names `id`, `date_created`, `date_updated`, `user_created`,
  `user_updated` do not open the drawer
- ❌ `translations` - keeps its own edit path
- ❌ Nested relational columns such as `author.name` (not editable)
- ❌ Image fields (`file-image`, `image`) - keep the inline image editor
- ❌ The polymorphic `item` field of a many-to-any junction collection
- ❌ Draft view of a versioned collection on Directus 12

## Unsupported Fields (Inline Popover)

### File Fields (Non-Image)
- ❌ Inline popover: `file` and `files` (PDFs, Word, Excel, etc.) have no inline editor
- They are relational and open the drawer instead (see "Relational Fields (Drawer Editing)")
- Note: Only IMAGE files are supported inline, not documents

### Tags & Complex Fields
- ❌ `tags` - Tag input (Issue #10)
- ❌ `json` - JSON editor
- ❌ `csv` - CSV data

### Security-Sensitive Fields
- ❌ `hash` - Password/hash fields
- ❌ `input-hash` - Hash input
- ❌ `input-password` - Password input

### Other Unsupported Types
- ❌ `geometry` - Geographic data
- ❌ `map` - Map interface
- ❌ `list` - List interface
- ❌ `repeater` - Repeater fields
- ❌ `select-multiple-dropdown` - Multi-select
- ❌ `select-multiple-checkbox` - Multi-checkbox
- ❌ `input-code` - Code editor
- ❌ `input-multiline` - Multiline input
- ❌ `input-autocomplete-api` - API autocomplete

## Visual Indicators

### Binary Approach: Edit or Lock
- ✏️ **Edit Icon** - Field is fully editable
- 🔒 **Lock Icon** - Field is NOT editable

### Visual Feedback (Edit Mode Only)
- **Icons** - Only shown when edit mode is active
- **Tooltips** - Explain why field is not editable
- **Opacity** - Non-editable fields are dimmed (70% opacity)
- **Cursor** - Non-editable fields show `not-allowed` cursor
- **Hover** - Subtle background change on non-editable fields

## Configuration

Fields are automatically checked for:
- Field type compatibility
- Interface compatibility
- Read-only status
- System field status (id, date_created, etc.)
- Security-sensitive patterns (password, secret, token)

## Adding New Field Support

To add support for a new field type:

1. Update `src/constants/supportedFields.ts`:
   - Add to `SUPPORTED_FIELD_TYPES`
   - Add to `SUPPORTED_INTERFACES`

2. Implement custom renderer if needed:
   - Create component in `src/components/CellRenderers/`
   - Add to `EditableCellRelational.vue`

3. Test thoroughly:
   - Verify data saves correctly
   - Check for data corruption
   - Test edge cases

4. Update this documentation

## Important Notes

### Image vs File Fields
- **Images Only inline**: Only image fields (`file-image`, `image` interfaces) use the inline file picker
- **No Documents inline**: General file fields for PDFs, Word docs, etc. have no inline editor; they open the drawer
- **UUID Handling**: Image fields using UUID references are automatically detected and supported

### No Partial Support
- The extension uses a binary approach: fields are either fully editable or locked
- There's no "partial" or "limited" support state
- This provides clear user expectations and prevents confusion

## Safety First

This feature prioritizes data integrity over convenience. Fields are disabled by default unless explicitly verified as safe for inline editing. This prevents:
- Data corruption
- Data loss
- Invalid data states
- Security vulnerabilities

## Known Limitations

1. **Tags Fields** (Issue #10): Complex implementation needed
2. **Multiple Files / Document Files**: No inline editor (only images inline); they open the relational drawer

## Recent Fixes

1. **Date/Time Fields** (Issue #5): ✅ Fixed - All date/time pickers now work correctly