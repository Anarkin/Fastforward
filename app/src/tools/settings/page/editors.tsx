import { CloseIcon } from '../../../lib/page/icons';
import { MenuButton } from '../../../lib/page/menu';
import { keyPressed } from '../../../lib/page/shortcuts';
import { labelTip, tip } from '../../../lib/page/tips';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { blankOf } from '../../../lib/shared/shapes';
import type {
  ChoiceShape,
  EitherShape,
  ListShape,
  RecordShape,
  Shape,
} from '../../../lib/shared/shapes';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { settingsKeymap } from './keymap';
import { shownView } from './state';
import { useSettings, useSettingsActions } from './store';
import { Swatch } from './swatch';
import {
  colorsIn,
  deepField,
  flatFields,
  fullSummaryOf,
  isInlineList,
  isPair,
  itemsOf,
  sides,
  summaryOf,
  textOf,
  typedValue,
  valueAtField,
  withBlank,
  withDeepField,
  withItem,
  withoutExpanded,
  withoutItem,
} from './values';

interface EditorProps<S extends Shape> {
  shape: S;
  value: unknown;
  field: string;
  label: string;
  optional?: boolean;
  onChange: (value: unknown) => void;
  onDraft: (value: unknown) => void;
}

const useLocked = () =>
  useSettings((state) => state.listed?.changeable !== true);

function FlagEditor({ value, field, label, onChange }: EditorProps<Shape>) {
  const locked = useLocked();
  return (
    <span className="setting-flag">
      <input
        type="checkbox"
        {...{ [focusNameAttribute]: field }}
        aria-label={label}
        checked={value === true}
        disabled={locked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </span>
  );
}

const limitsOf = (shape: Shape) =>
  shape.kind === 'number' && shape.min !== undefined && shape.max !== undefined
    ? strings.settingsTool.range(shape.min, shape.max)
    : undefined;

function TextEditor({
  shape,
  value,
  field,
  label,
  optional = false,
  onChange,
}: EditorProps<Shape>) {
  const locked = useLocked();
  const typed = useSettings((state) => {
    const typing = shownView(state).typed;
    return typing?.field === field ? typing.text : undefined;
  });
  const { type } = useSettingsActions();
  const saved = textOf(value);
  const commit = () => {
    if (typed === undefined) {
      return;
    }
    type(field, undefined);
    if (typed !== saved) {
      onChange(typedValue(shape, typed, optional));
    }
  };
  return (
    <input
      className="prompt-input"
      type="text"
      {...tip(limitsOf(shape))}
      {...{ [focusNameAttribute]: field }}
      aria-label={label}
      spellCheck={false}
      autoComplete="off"
      disabled={locked}
      value={typed ?? saved}
      onChange={(event) => type(field, event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (keyPressed(settingsKeymap.commit, event)) {
          event.preventDefault();
          commit();
        } else if (
          typed !== undefined &&
          keyPressed(settingsKeymap.revert, event)
        ) {
          event.preventDefault();
          event.stopPropagation();
          type(field, undefined);
        }
      }}
    />
  );
}

function ColorEditor(props: EditorProps<Shape>) {
  const typed = useSettings((state) => {
    const typing = shownView(state).typed;
    return typing?.field === props.field ? typing.text : undefined;
  });
  return (
    <span className="setting-colored">
      <Swatch color={typed ?? textOf(props.value)} path={props.field} />
      <TextEditor {...props} />
    </span>
  );
}

function ChoiceMenu({
  field,
  label,
  shown,
  choices,
}: {
  field: string;
  label: string;
  shown: string;
  choices: readonly {
    readonly label: string;
    readonly chosen: boolean;
    readonly choose: () => void;
  }[];
}) {
  const locked = useLocked();
  const scrolling = useShell((state) => state.scrolling);
  return (
    <MenuButton
      title={label}
      label={shown}
      scrolling={scrolling}
      disabled={locked}
      trigger={(button) => button?.setAttribute(focusNameAttribute, field)}
      items={choices.map(({ label: named, chosen, choose }) => ({
        label: named,
        checked: chosen,
        onClick: choose,
      }))}
    />
  );
}

function ChoiceEditor({
  shape,
  value,
  field,
  label,
  onChange,
}: EditorProps<ChoiceShape>) {
  return (
    <ChoiceMenu
      field={field}
      label={label}
      shown={textOf(value) || strings.settingsTool.unset}
      choices={shape.choices.map((choice) => ({
        label: choice,
        chosen: choice === value,
        choose: () => onChange(choice),
      }))}
    />
  );
}

function EitherEditor(props: EditorProps<EitherShape>) {
  const { shape, value, field, label, onChange, onDraft } = props;
  const word = shape.choices.find((choice) => choice === value);
  return (
    <div className="setting-either">
      <ChoiceMenu
        field={field}
        label={label}
        shown={word ?? strings.settingsTool.own}
        choices={[
          {
            label: strings.settingsTool.own,
            chosen: word === undefined,
            choose: () => {
              if (word !== undefined) {
                onDraft(blankOf(shape.otherwise));
              }
            },
          },
          ...shape.choices.map((choice) => ({
            label: choice,
            chosen: choice === word,
            choose: () => onChange(choice),
          })),
        ]}
      />
      {word === undefined && <ValueEditor {...props} shape={shape.otherwise} />}
    </div>
  );
}

function PairEditor({
  shape,
  value,
  field,
  label,
  onChange,
  onDraft,
}: EditorProps<RecordShape>) {
  return (
    <div className="setting-pair">
      {sides.map((side) => (
        <ValueEditor
          key={side}
          shape={shape.fields[side]}
          value={deepField(value, [side])}
          field={`${field}.${side}`}
          label={`${label}.${side}`}
          onChange={(next) =>
            onChange(withDeepField(shape, value, [side], next))
          }
          onDraft={(next) => onDraft(withDeepField(shape, value, [side], next))}
        />
      ))}
    </div>
  );
}

function RecordItem({
  shape,
  value,
  field,
  label,
  onChange,
  onDraft,
  onRemove,
}: EditorProps<RecordShape> & { onRemove: () => void }) {
  const locked = useLocked();
  const expanded = useSettings((state) =>
    shownView(state).expanded.includes(field),
  );
  const { expand } = useSettingsActions();
  const summary = summaryOf(shape, value) || label;
  const fullSummary = fullSummaryOf(shape, value) || label;
  return (
    <div className="setting-record">
      <div className="setting-record-title">
        <button
          type="button"
          className="setting-expand"
          {...{ [focusNameAttribute]: field }}
          aria-expanded={expanded}
          onClick={() => expand(field, !expanded)}
        >
          <span className="setting-twisty">
            {expanded ? strings.symbols.open : strings.symbols.closed}
          </span>
          {colorsIn(shape).map((keys) => (
            <Swatch
              key={keys.join('.')}
              color={textOf(deepField(value, keys))}
              path={keys.join('.')}
            />
          ))}
          <span
            className="setting-summary"
            {...tip(fullSummary, { cut: fullSummary === summary })}
          >
            {summary}
          </span>
        </button>
        <button
          type="button"
          className="nav-button"
          {...labelTip(strings.settingsTool.removeItem)}
          disabled={locked}
          onClick={onRemove}
        >
          <CloseIcon />
        </button>
      </div>
      {expanded && (
        <div className="setting-fields">
          {flatFields(shape).map(({ keys, shape: inner, optional }) => {
            const path = `${field}.${keys.join('.')}`;
            const placed =
              (change: (next: unknown) => void) => (next: unknown) =>
                change(withDeepField(shape, value, keys, next));
            return (
              <div className="setting-field" key={path}>
                <span className="setting-field-name">{keys.join('.')}</span>
                <ValueEditor
                  shape={inner}
                  value={deepField(value, keys)}
                  field={path}
                  label={path}
                  optional={optional}
                  onChange={placed(onChange)}
                  onDraft={placed(onDraft)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function firstFieldTarget(prefix: string, shape: Shape): string {
  if (shape.kind === 'record') {
    if (isPair(shape)) {
      return `${prefix}.${sides[0]}`;
    }
    const [first] = flatFields(shape);
    return first === undefined
      ? prefix
      : firstFieldTarget(`${prefix}.${first.keys.join('.')}`, first.shape);
  }
  if (shape.kind === 'list') {
    return shape.length !== undefined && shape.length > 0
      ? firstFieldTarget(`${prefix}[0]`, shape.item)
      : `${prefix}.add`;
  }
  return prefix;
}

function ListEditor({
  shape,
  value,
  field,
  onChange,
  onDraft,
}: EditorProps<ListShape>) {
  const locked = useLocked();
  const expanded = useSettings((state) => shownView(state).expanded);
  const settingPath = field.replace(/\[.*$/s, '');
  const savedCount = useSettings((state) => {
    const draft = shownView(state).drafts[settingPath];
    if (
      draft === undefined ||
      draft.refused !== undefined ||
      state.sent.has(settingPath)
    ) {
      return undefined;
    }
    const saved = state.listed?.settings.find(
      (each) => each.path === settingPath,
    )?.value;
    const savedList = valueAtField(saved, settingPath, field);
    return Array.isArray(savedList) ? savedList.length : 0;
  });
  const { expand, updateView, want } = useSettingsActions();
  const items = itemsOf(value);
  const fixed = shape.length !== undefined;
  const { item } = shape;
  const remove = (index: number) => {
    updateView({ expanded: withoutExpanded(expanded, field, index) });
    const next = withoutItem(value, index);
    if (
      items[index] === null ||
      (savedCount !== undefined && index >= savedCount)
    ) {
      onDraft(next);
      return;
    }
    onChange(next);
  };
  const add = () => {
    const added = `${field}[${items.length}]`;
    onDraft(withBlank(value, shape));
    if (item.kind === 'record') {
      expand(added, true);
    }
    want({ field: firstFieldTarget(added, item) });
  };
  return (
    <div className={isInlineList(shape) ? 'setting-items' : 'setting-records'}>
      {items.map((each, index) => {
        const props = {
          value: each,
          field: `${field}[${index}]`,
          label: `${field}[${index}]`,
          onChange: (next: unknown) => onChange(withItem(value, index, next)),
          onDraft: (next: unknown) => onDraft(withItem(value, index, next)),
        };
        return item.kind === 'record' ? (
          <RecordItem
            key={index}
            {...props}
            shape={item}
            onRemove={() => remove(index)}
          />
        ) : (
          <span className="setting-item" key={index}>
            <ValueEditor {...props} shape={item} />
            {!fixed && (
              <button
                type="button"
                className="nav-button"
                {...labelTip(strings.settingsTool.removeItem)}
                disabled={locked}
                onClick={() => remove(index)}
              >
                <CloseIcon />
              </button>
            )}
          </span>
        );
      })}
      {!fixed && (
        <button
          type="button"
          className="nav-button worded setting-add"
          {...{ [focusNameAttribute]: `${field}.add` }}
          disabled={locked}
          onClick={add}
        >
          {strings.settingsTool.addItem}
        </button>
      )}
    </div>
  );
}

export function ValueEditor({ shape, ...props }: EditorProps<Shape>) {
  switch (shape.kind) {
    case 'flag':
      return <FlagEditor shape={shape} {...props} />;
    case 'color':
      return <ColorEditor shape={shape} {...props} />;
    case 'number':
    case 'text':
      return <TextEditor shape={shape} {...props} />;
    case 'choice':
      return <ChoiceEditor shape={shape} {...props} />;
    case 'either':
      return <EitherEditor shape={shape} {...props} />;
    case 'list':
      return <ListEditor shape={shape} {...props} />;
    case 'record':
      return isPair(shape) ? <PairEditor shape={shape} {...props} /> : null;
    case 'dictionary':
      return null;
    default:
      return shape satisfies never;
  }
}
