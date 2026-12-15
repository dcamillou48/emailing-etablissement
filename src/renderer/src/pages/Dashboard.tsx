import { Alert, Badge, Button, Card, Group, Progress, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core'
import { IconInfoCircle, IconRefresh } from '@tabler/icons-react'
import { useCallback, useEffect, useState } from 'react'
import type { OutlookStatus, Dashboard as D } from '@shared/types'
import type { Page } from '../App'
import { api, onEngineEvent } from '../api'
import { STATUS_LABEL, attempt, formatDate, notifyOk } from '../util'

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card withBorder padding="md">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text fz={28} fw={700} lh={1.2}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Card>
  )
}

export function Dashboard({
  outlook,
  goTo,
  onCheckOutlook
}: {
  outlook: OutlookStatus | null
  goTo: (p: Page) => void
  onCheckOutlook: () => void
}) {
  const [d, setD] = useState<D | null>(null)
  const [checking, setChecking] = useState(false)

  const load = useCallback(async () => setD(await api['dashboard:get']()), [])
  useEffect(() => {
    void load()
    return onEngineEvent((e) => {
      if (e.type === 'progress') void load()
    })
  }, [load])

  if (!d) return null

  const checkInbox = async () => {
    setChecking(true)
    const r = await attempt(() => api['inbox:check']())
    setChecking(false)
    if (r) {
      notifyOk(
        `Relève terminée : ${r.unsubscribes} désinscription(s), ${r.hardBounces} adresse(s) bloquée(s), ${r.softBounces} échec(s) temporaire(s), ${r.replies} nouvelle(s) réponse(s).`
      )
      if (r.errors.length) r.errors.forEach((er) => attempt(() => Promise.reject(new Error(er))))
      void load()
    }
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Tableau de bord</Title>
        <Button
          variant="light"
          leftSection={<IconRefresh size={16} />}
          loading={checking}
          disabled={!outlook?.available || d.entities === 0}
          onClick={checkInbox}
        >
          Relever les boîtes maintenant
        </Button>
      </Group>

      {(!outlook?.available || d.entities === 0 || d.contacts === 0) && (
        <Alert icon={<IconInfoCircle />} title="Pour commencer" variant="light">
          <Stack gap={4}>
            {!outlook?.available && (
              <Text size="sm">
                1. Ouvrez Outlook classique sur cet ordinateur, puis{' '}
                <Button variant="transparent" p={0} h="auto" size="compact-sm" onClick={onCheckOutlook}>
                  vérifiez qu'il répond
                </Button>
                .{outlook?.problem ? ` ${outlook.problem}` : ''}
              </Text>
            )}
            {d.entities === 0 && (
              <Text size="sm">
                2. Créez une{' '}
                <Button variant="transparent" p={0} h="auto" size="compact-sm" onClick={() => goTo('entities')}>
                  entité expéditrice
                </Button>{' '}
                (l'adresse qui enverra les e-mails : la vôtre ou une boîte partagée).
              </Text>
            )}
            {d.contacts === 0 && (
              <Text size="sm">
                3. Importez vos{' '}
                <Button variant="transparent" p={0} h="auto" size="compact-sm" onClick={() => goTo('contacts')}>
                  contacts
                </Button>{' '}
                depuis un fichier Excel.
              </Text>
            )}
          </Stack>
        </Alert>
      )}

      <SimpleGrid cols={4}>
        <Stat label="Contacts actifs" value={d.activeContacts} hint={`${d.contacts} au total`} />
        <Stat label="E-mails envoyés (30 jours)" value={d.sentLast30Days} />
        <Stat label="Adresses bloquées (rebonds)" value={d.bouncedContacts} />
        <Stat label="Désinscriptions" value={d.unsubscribes} />
      </SimpleGrid>

      {d.running.length > 0 && (
        <Card withBorder>
          <Title order={4} mb="sm">
            Envois en cours
          </Title>
          <Stack>
            {d.running.map((c) => {
              const done = c.progress.envoye + c.progress.echec + c.progress.rebond
              return (
                <div key={c.id}>
                  <Group justify="space-between" mb={4}>
                    <Text fw={500}>{c.name}</Text>
                    <Group gap="xs">
                      <Badge color={STATUS_LABEL[c.status].color}>{STATUS_LABEL[c.status].label}</Badge>
                      <Text size="sm" c="dimmed">
                        {done} / {c.progress.total}
                      </Text>
                    </Group>
                  </Group>
                  <Progress value={c.progress.total ? (100 * done) / c.progress.total : 0} animated={c.status === 'en_cours'} />
                </div>
              )
            })}
          </Stack>
        </Card>
      )}

      <SimpleGrid cols={2}>
        <Card withBorder>
          <Title order={4} mb="sm">
            Dernières campagnes
          </Title>
          {d.recent.length === 0 ? (
            <Text c="dimmed" size="sm">
              Aucune campagne pour l'instant.
            </Text>
          ) : (
            <Table>
              <Table.Tbody>
                {d.recent.map((c) => (
                  <Table.Tr key={c.id}>
                    <Table.Td>{c.name}</Table.Td>
                    <Table.Td>
                      <Badge variant="light" color={STATUS_LABEL[c.status].color}>
                        {STATUS_LABEL[c.status].label}
                      </Badge>
                    </Table.Td>
                    <Table.Td c="dimmed">{formatDate(c.startedAt ?? c.createdAt)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Card>
        <Card withBorder>
          <Title order={4} mb="sm">
            Volumes envoyés par adresse (24 heures glissantes)
          </Title>
          {d.quotas.length === 0 ? (
            <Text c="dimmed" size="sm">
              Aucune entité expéditrice.
            </Text>
          ) : (
            <Stack gap="sm">
              {d.quotas.map((q) => (
                <div key={q.mailbox}>
                  <Group justify="space-between">
                    <Text size="sm">{q.mailbox}</Text>
                    <Text size="sm" c="dimmed">
                      {q.used24h} / {q.cap}
                    </Text>
                  </Group>
                  <Progress value={(100 * q.used24h) / q.cap} color={q.used24h / q.cap > 0.8 ? 'orange' : 'blue'} />
                </div>
              ))}
              <Text size="xs" c="dimmed">
                {d.repliesToRead} réponse(s) d'élèves ou de parents reçue(s) ces 14 derniers jours : lisez-les dans
                Outlook, dans la boîte partagée.
              </Text>
            </Stack>
          )}
        </Card>
      </SimpleGrid>
    </Stack>
  )
}
