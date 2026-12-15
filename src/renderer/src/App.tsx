import { AppShell, Badge, Box, Button, Group, NavLink, Stack, Text, Title, Tooltip } from '@mantine/core'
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
import type { OutlookStatus } from '@shared/types'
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
  const [outlook, setOutlook] = useState<OutlookStatus | null>(null)
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  const refreshOutlook = useCallback(async () => {
    setOutlook(await api['outlook:status']())
  }, [])

  useEffect(() => {
    void (async () => {
      const key = await api['settings:recoveryKey']()
      setNeedsSetup(key !== null)
      await refreshOutlook()
    })()
    return onEngineEvent((e) => {
      if (e.type === 'outlook') setOutlook(e.status)
      if (e.type === 'engine') {
        notifications.show({
          color: e.level === 'error' ? 'red' : e.level === 'warning' ? 'orange' : 'blue',
          message: e.message,
          autoClose: e.level === 'info' ? 5000 : false
        })
      }
    })
  }, [refreshOutlook])

  if (needsSetup === null) return null
  if (needsSetup)
    return (
      <Setup
        onDone={async () => {
          setNeedsSetup(false)
          await refreshOutlook()
        }}
      />
    )

  const checkOutlook = async () => {
    setBusy(true)
    const r = await attempt(() => api['outlook:check']())
    if (r) setOutlook(r)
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
          {outlook?.available && outlook.account ? (
            <Group gap="sm">
              <Text size="sm" c="dimmed">
                Envoi par Outlook : {outlook.account.name} ({outlook.account.username})
              </Text>
              <Button size="xs" variant="subtle" loading={busy} onClick={checkOutlook}>
                Vérifier
              </Button>
            </Group>
          ) : (
            <Tooltip
              multiline
              w={360}
              label={outlook?.problem ?? 'Le logiciel envoie par Outlook classique : cliquez pour vérifier qu’il répond.'}
            >
              <Button size="xs" color={outlook?.problem ? 'orange' : undefined} loading={busy} onClick={checkOutlook}>
                {outlook?.problem ? 'Outlook indisponible : réessayer' : 'Vérifier Outlook'}
              </Button>
            </Tooltip>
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
          {page === 'dashboard' && <Dashboard outlook={outlook} goTo={setPage} onCheckOutlook={checkOutlook} />}
          {page === 'contacts' && <Contacts />}
          {page === 'entities' && <Entities />}
          {page === 'campaigns' && <Campaigns outlook={outlook} />}
          {page === 'journal' && <Journal />}
          {page === 'settings' && <Settings outlook={outlook} onCheckOutlook={checkOutlook} />}
        </Box>
      </AppShell.Main>
    </AppShell>
  )
}
