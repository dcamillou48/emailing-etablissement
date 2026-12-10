import { AppShell, Badge, Box, Button, Group, NavLink, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  IconAddressBook,
  IconBuilding,
  IconChartBar,
  IconListCheck,
  IconMail,
  IconSettings
} from '@tabler/icons-react'
import { useCallback, useEffect, useState } from 'react'
import type { AuthStatus } from '@shared/types'
import { api, onEngineEvent } from './api'
import { Campaigns } from './pages/Campaigns'
import { Contacts } from './pages/Contacts'
import { Dashboard } from './pages/Dashboard'
import { Entities } from './pages/Entities'
import { Journal } from './pages/Journal'
import { Settings } from './pages/Settings'
import { Setup } from './pages/Setup'
import { attempt } from './util'

export type Page = 'dashboard' | 'contacts' | 'entities' | 'campaigns' | 'settings' | 'journal'

const NAV: { page: Page; label: string; icon: typeof IconMail }[] = [
  { page: 'dashboard', label: 'Tableau de bord', icon: IconChartBar },
  { page: 'campaigns', label: 'Campagnes', icon: IconMail },
  { page: 'contacts', label: 'Contacts', icon: IconAddressBook },
  { page: 'entities', label: 'Entités expéditrices', icon: IconBuilding },
  { page: 'journal', label: 'Journal', icon: IconListCheck },
  { page: 'settings', label: 'Réglages', icon: IconSettings }
]

export function App() {
  const [page, setPage] = useState<Page>('dashboard')
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  const refreshAuth = useCallback(async () => {
    setAuth(await api['auth:status']())
  }, [])

  useEffect(() => {
    void (async () => {
      const key = await api['settings:recoveryKey']()
      setNeedsSetup(key !== null)
      await refreshAuth()
    })()
    return onEngineEvent((e) => {
      if (e.type === 'engine') {
        notifications.show({
          color: e.level === 'error' ? 'red' : e.level === 'warning' ? 'orange' : 'blue',
          message: e.message,
          autoClose: e.level === 'info' ? 5000 : false
        })
      }
    })
  }, [refreshAuth])

  if (needsSetup === null) return null
  if (needsSetup)
    return (
      <Setup
        onDone={async () => {
          setNeedsSetup(false)
          await refreshAuth()
        }}
      />
    )

  const signIn = async () => {
    setBusy(true)
    const r = await attempt(() => api['auth:login']())
    if (r) setAuth(r)
    setBusy(false)
  }

  return (
    <AppShell navbar={{ width: 240, breakpoint: 0 }} header={{ height: 56 }} padding="lg">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group gap="xs">
            <IconMail size={22} />
            <Title order={4}>E-mailing établissement</Title>
            <Badge variant="light" color="grape">
              Prototype
            </Badge>
          </Group>
          {auth?.account ? (
            <Group gap="sm">
              <Text size="sm" c="dimmed">
                Connecté : {auth.account.name} ({auth.account.username})
              </Text>
              <Button
                size="xs"
                variant="subtle"
                onClick={async () => setAuth(await api['auth:logout']())}
              >
                Se déconnecter
              </Button>
            </Group>
          ) : auth?.configured ? (
            <Button size="xs" loading={busy} onClick={signIn}>
              Se connecter à Microsoft 365
            </Button>
          ) : (
            <Button size="xs" variant="light" onClick={() => setPage('settings')}>
              Configurer Microsoft 365
            </Button>
          )}
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <Stack gap={2}>
          {NAV.map((n) => (
            <NavLink
              key={n.page}
              label={n.label}
              leftSection={<n.icon size={18} />}
              active={page === n.page}
              onClick={() => setPage(n.page)}
            />
          ))}
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>
        <Box maw={1200}>
          {page === 'dashboard' && <Dashboard auth={auth} goTo={setPage} />}
          {page === 'contacts' && <Contacts />}
          {page === 'entities' && <Entities />}
          {page === 'campaigns' && <Campaigns auth={auth} />}
          {page === 'journal' && <Journal />}
          {page === 'settings' && <Settings onSaved={refreshAuth} />}
        </Box>
      </AppShell.Main>
    </AppShell>
  )
}
