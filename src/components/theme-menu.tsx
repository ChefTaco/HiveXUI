import { Monitor, Moon, Sun } from 'lucide-react';
import { Menu } from '@ui';
import { setThemePreference, THEME_PREFERENCES, useTheme, useThemePreference, type ThemePreference } from '@lib/theme';

const LABEL: Record<ThemePreference, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const ICON = { system: Monitor, light: Sun, dark: Moon } as const;

/** The top bar's theme choice: follow the system, or keep light or dark. Remembered in this browser. */
export function ThemeMenu() {
  const preference = useThemePreference();
  const theme = useTheme();
  const Current = ICON[preference];
  const label = preference === 'system' ? `Theme: System (${LABEL[theme].toLowerCase()})` : `Theme: ${LABEL[preference]}`;
  return (
    <Menu
      label={label}
      iconOnly
      variant="ghost"
      size="sm"
      className="theme-menu"
      icon={<Current className="btn-ico" aria-hidden="true" />}
      items={THEME_PREFERENCES.map((choice) => {
        const ChoiceIcon = ICON[choice];
        return {
          id: choice,
          label: LABEL[choice],
          icon: <ChoiceIcon aria-hidden="true" />,
          checked: choice === preference,
          onSelect: () => setThemePreference(choice),
        };
      })}
    />
  );
}
