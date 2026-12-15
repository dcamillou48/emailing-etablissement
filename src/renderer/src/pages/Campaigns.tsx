import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Progress,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Textarea,
  Title,
  Tooltip
} from '@mantine/core'
import {
  IconArrowLeft,
  IconCopy,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconSend,
  IconTestPipe,
  IconTrash
} from '@tabler/icons-react'
import { useCallback, useEffect, useState } from 'react'
import type { OutlookStatus, Campaign, CampaignSummary, Entity, SendRow } from '@shared/types'
import { api, onEngineEvent } from '../api'
import { STATUS_LABEL, attempt, formatDate, notifyOk } from '../util'

type View = { kind: 'list' } | { kind: 'edit'; id: number } | { kind: 'detail'; id: number }

export function Campaigns({ outlook }: { outlook: OutlookStatus | null }) {
  const [view, setView] = useState<View>({ kind: 'list' })
  if (view.kind === 'edit')
    return <Editor id={view.id} outlook={outlook} onBack={() => setView({ kind: 'list' })} onStarted={(id) => setView({ kind: 'detail', id })} />
  if (view.kind === 'detail') return <Detail id={view.id} outlook={outlook} onBack={() => setView({ kind: 'list' })} />
  return <List open={(c) => setView(c.status === 'brouillon' ? { kind: 'edit', id: c.id } : { kind: 'detail', id: c.id })} />
}

// ---------------------------------------------------------------------------

function List({ open }: { open: (c: Campaign) => void }) {
  const [list, setList] = useState<CampaignSummary[]>([])
  const load = useCallback(async () => setList(await api['campaigns:list']()), [])
  useEffect(() => {
    void load()
    return onEngineEvent((e) => {
      if (e.type === 'progress') void load()
    })
  }, [load])

  const create = async () => {
    const c = await attempt(() => api['campaigns:save']({ name: 'Nouvelle campagne' }))
    if (c) open(c)
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Campagnes</Title>
        <Button leftSection={<IconPlus size={18} />} onClick={create}>
          Nouvelle campagne
        </Button>
      </Group>
      <Table highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Nom</Table.Th>
            <Table.Th>Entité</Table.Th>
            <Table.Th>Type</Table.Th>
            <Table.Th>État</Table.Th>
            <Table.Th>Envoyés</Table.Th>
            <Table.Th>Date</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {list.map((c) => (
            <Table.Tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => open(c)}>
              <Table.Td fw={500}>{c.name}</Table.Td>
              <Table.Td>{c.entityName ?? '—'}</Table.Td>
              <Table.Td>{c.kind === 'essentiel' ? 'Essentiel' : 'Information'}</Table.Td>
              <Table.Td>
                <Badge variant="light" color={STATUS_LABEL[c.status].color}>
                  {STATUS_LABEL[c.status].label}
                </Badge>
              </Table.Td>
              <Table.Td>{c.progress.total ? `${c.progress.envoye} / ${c.progress.total}` : '—'}</Table.Td>
              <Table.Td c="dimmed">{formatDate(c.startedAt ?? c.createdAt)}</Table.Td>
              <Table.Td onClick={(e) => e.stopPropagation()}>
                <Group gap={4} justify="flex-end" wrap="nowrap">
                  <Tooltip label="Dupliquer">
                    <ActionIcon
                      variant="subtle"
                      onClick={async () => {
                        await attempt(() => api['campaigns:duplicate'](c.id))
                        void load()
                      }}
                    >
                      <IconCopy size={16} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Supprimer">
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={async () => {
                        await attempt(() => api['campaigns:remove'](c.id))
                        void load()
                      }}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {list.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Aucune campagne. Cliquez sur « Nouvelle campagne ».
        </Text>
      )}
    </Stack>
  )
}

// ---------------------------------------------------------------------------

function Editor({
  id,
  outlook,
  onBack,
  onStarted
}: {
  id: number
  outlook: OutlookStatus | null
  onBack: () => void
  onStarted: (id: number) => void
}) {
  const [c, setC] = useState<Campaign | null>(null)
  const [entities, setEntities] = useState<Entity[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [preview, setPreview] = useState<{ html: string; text: string; recipients: number } | null>(null)
  const [testAddr, setTestAddr] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [settingsRate, setSettingsRate] = useState(25)

  useEffect(() => {
    void (async () => {
      const [cc, ee, cl, s] = await Promise.all([
        api['campaigns:get'](id),
        api['entities:list'](),
        api['contacts:classes'](),
        api['settings:get']()
      ])
      setC(cc)
      setEntities(ee)
      setClasses(cl)
      setSettingsRate(s.ratePerMinute)
      if (!cc.entityId && ee.length === 1) setC({ ...cc, entityId: ee[0].id })
    })()
  }, [id])

  useEffect(() => {
    if (outlook?.account && !testAddr) setTestAddr(outlook.account.username)
  }, [outlook, testAddr])

  // Aperçu et enregistrement automatique.
  useEffect(() => {
    if (!c) return
    const t = setTimeout(async () => {
      setPreview(await api['campaigns:preview'](c))
      await attempt(() => api['campaigns:save'](c))
    }, 400)
    return () => clearTimeout(t)
  }, [c])

  if (!c) return null
  const set = (patch: Partial<Campaign>) => setC({ ...c, ...patch })
  const ready = Boolean(c.entityId && c.subject.trim() && c.body.trim())

  const sendTest = async () => {
    setBusy(true)
    await attempt(() => api['campaigns:save'](c))
    const ok = await attempt(() => api['campaigns:sendTest'](c.id, testAddr.trim()).then(() => true))
    setBusy(false)
    if (ok) notifyOk(`E-mail de test envoyé à ${testAddr}.`)
  }

  const start = async () => {
    setBusy(true)
    await attempt(() => api['campaigns:save'](c))
    const r = await attempt(() => api['campaigns:start'](c.id))
    setBusy(false)
    setConfirm(false)
    if (r) onStarted(r.id)
  }

  const minutes = preview ? Math.ceil((preview.recipients * Math.ceil(60000 / settingsRate)) / 60000) : 0

  return (
    <Stack>
      <Group>
        <ActionIcon variant="subtle" onClick={onBack}>
          <IconArrowLeft />
        </ActionIcon>
        <Title order={2}>Préparer la campagne</Title>
        <Badge variant="light">Brouillon enregistré automatiquement</Badge>
      </Group>

      <SimpleGrid cols={2} spacing="lg">
        <Stack>
          <TextInput label="Nom interne de la campagne" value={c.name} onChange={(e) => set({ name: e.currentTarget.value })} />
          <Select
            label="Entité expéditrice"
            withAsterisk
            placeholder={entities.length ? 'Choisir' : "Créez d'abord une entité"}
            data={entities.map((e) => ({ value: String(e.id), label: `${e.name} <${e.mailbox}>` }))}
            value={c.entityId ? String(c.entityId) : null}
            onChange={(v) => set({ entityId: v ? Number(v) : null })}
          />
          <Group grow align="flex-start">
            <Select
              label="Destinataires"
              data={[{ value: '', label: 'Tous les contacts actifs' }, ...classes.map((x) => ({ value: x, label: `Classe ${x}` }))]}
              value={c.targetClasse}
              onChange={(v) => set({ targetClasse: v ?? '' })}
              allowDeselect={false}
            />
            <Select
              label="Type d'envoi"
              data={[
                { value: 'non_essentiel', label: 'Information (avec désinscription)' },
                { value: 'essentiel', label: 'Essentiel (vie scolaire obligatoire)' }
              ]}
              value={c.kind}
              onChange={(v) => set({ kind: (v as Campaign['kind']) ?? 'non_essentiel' })}
              allowDeselect={false}
            />
          </Group>
          {c.kind === 'essentiel' && (
            <Alert color="yellow" variant="light">
              Un envoi « essentiel » part aussi aux personnes désinscrites. Réservez-le aux informations
              indispensables à la scolarité (absences, examens, sécurité).
            </Alert>
          )}
          <TextInput
            label="Objet de l'e-mail"
            withAsterisk
            value={c.subject}
            onChange={(e) => set({ subject: e.currentTarget.value })}
          />
          <Group justify="space-between" align="flex-end">
            <Text size="sm" fw={500}>
              Message
            </Text>
            <SegmentedControl
              size="xs"
              value={c.bodyFormat}
              onChange={(v) => set({ bodyFormat: v as Campaign['bodyFormat'] })}
              data={[
                { value: 'texte', label: 'Texte simple' },
                { value: 'html', label: 'HTML (avancé)' }
              ]}
            />
          </Group>
          <Textarea
            autosize
            minRows={12}
            value={c.body}
            onChange={(e) => set({ body: e.currentTarget.value })}
            placeholder={'Bonjour {{prenom}},\n\nLaissez une ligne vide entre deux paragraphes.\n\nCordialement,'}
            styles={{ input: { fontFamily: c.bodyFormat === 'html' ? 'monospace' : undefined } }}
          />
          <Text size="xs" c="dimmed">
            Champs personnalisés : {'{{prenom}}'}, {'{{nom}}'}, {'{{classe}}'}, {'{{email}}'}. Les liens commençant
            par https:// deviennent cliquables.
          </Text>
        </Stack>

        <Stack>
          <Card withBorder p="xs">
            <Tabs defaultValue="html">
              <Tabs.List>
                <Tabs.Tab value="html">Aperçu</Tabs.Tab>
                <Tabs.Tab value="text">Version texte</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="html" pt="xs">
                <iframe
                  title="Aperçu"
                  sandbox=""
                  srcDoc={preview?.html ?? ''}
                  style={{ width: '100%', height: 480, border: 0, background: '#f3f4f6' }}
                />
              </Tabs.Panel>
              <Tabs.Panel value="text" pt="xs">
                <Text component="pre" size="xs" style={{ whiteSpace: 'pre-wrap', height: 480, overflow: 'auto' }}>
                  {preview?.text}
                </Text>
              </Tabs.Panel>
            </Tabs>
          </Card>

          <Card withBorder>
            <Text fw={500} mb="xs">
              1. Envoyer un test
            </Text>
            <Group align="flex-end">
              <TextInput
                style={{ flex: 1 }}
                label="Adresse de test"
                value={testAddr}
                onChange={(e) => setTestAddr(e.currentTarget.value)}
              />
              <Button
                variant="light"
                leftSection={<IconTestPipe size={16} />}
                disabled={!ready || !outlook?.account || !testAddr.trim()}
                loading={busy}
                onClick={sendTest}
              >
                Envoyer le test
              </Button>
            </Group>
          </Card>

          <Card withBorder>
            <Text fw={500} mb="xs">
              2. Lancer l'envoi
            </Text>
            <Text size="sm" c="dimmed" mb="sm">
              {preview ? `${preview.recipients} destinataire(s), environ ${minutes} minute(s) d'envoi.` : '…'}
              {!outlook?.account && ' Outlook doit répondre pour envoyer (bouton en haut à droite).'}
            </Text>
            <Button
              leftSection={<IconSend size={16} />}
              disabled={!ready || !outlook?.account || !preview?.recipients}
              onClick={() => setConfirm(true)}
            >
              Lancer l'envoi
            </Button>
          </Card>
        </Stack>
      </SimpleGrid>

      <Modal opened={confirm} onClose={() => setConfirm(false)} title="Confirmer l'envoi">
        <Stack>
          <Text>
            La campagne « {c.name} » va partir vers <b>{preview?.recipients}</b> destinataire(s), un e-mail par
            personne, pendant environ {minutes} minute(s). Laissez l'ordinateur allumé, le logiciel et Outlook ouverts ; en cas
            de coupure, l'envoi reprendra sans doublon.
          </Text>
          <Text size="sm" c="dimmed">
            Une fois lancée, la campagne ne peut plus être modifiée (mais elle peut être mise en pause).
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirm(false)}>
              Annuler
            </Button>
            <Button loading={busy} onClick={start} leftSection={<IconSend size={16} />}>
              Envoyer maintenant
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}

// ---------------------------------------------------------------------------

function Detail({ id, outlook, onBack }: { id: number; outlook: OutlookStatus | null; onBack: () => void }) {
  const [c, setC] = useState<CampaignSummary | null>(null)
  const [sends, setSends] = useState<SendRow[]>([])

  const load = useCallback(async () => {
    const [cc, ss] = await Promise.all([api['campaigns:get'](id), api['campaigns:sends'](id)])
    setC(cc)
    setSends(ss)
  }, [id])

  useEffect(() => {
    void load()
    let t: ReturnType<typeof setTimeout> | null = null
    const off = onEngineEvent((e) => {
      if (e.type === 'progress' && e.campaignId === id && !t) {
        t = setTimeout(() => {
          t = null
          void load()
        }, 1000)
      }
    })
    return () => {
      off()
      if (t) clearTimeout(t)
    }
  }, [id, load])

  if (!c) return null
  const p = c.progress
  const done = p.envoye + p.echec + p.rebond
  const errors = sends.filter((s) => s.status === 'echec' || s.status === 'rebond')

  return (
    <Stack>
      <Group>
        <ActionIcon variant="subtle" onClick={onBack}>
          <IconArrowLeft />
        </ActionIcon>
        <Title order={2}>{c.name}</Title>
        <Badge color={STATUS_LABEL[c.status].color}>{STATUS_LABEL[c.status].label}</Badge>
      </Group>
      <Text c="dimmed" size="sm">
        {c.entityName} · {c.kind === 'essentiel' ? 'Envoi essentiel' : 'Information'} ·{' '}
        {c.targetClasse ? `Classe ${c.targetClasse}` : 'Tous les contacts'} · lancée le {formatDate(c.startedAt)}
        {c.finishedAt && ` · terminée le ${formatDate(c.finishedAt)}`}
      </Text>

      <Card withBorder>
        <Group justify="space-between" mb="xs">
          <Text fw={500}>
            {done} / {p.total} traités
          </Text>
          {c.status === 'en_cours' && (
            <Button variant="light" color="orange" leftSection={<IconPlayerPause size={16} />} onClick={async () => setC(await api['campaigns:pause'](id))}>
              Mettre en pause
            </Button>
          )}
          {c.status === 'en_pause' && (
            <Button
              leftSection={<IconPlayerPlay size={16} />}
              disabled={!outlook?.account}
              onClick={async () => {
                const r = await attempt(() => api['campaigns:resume'](id))
                if (r) setC(r)
              }}
            >
              Reprendre
            </Button>
          )}
        </Group>
        <Progress.Root size="xl">
          <Progress.Section value={p.total ? (100 * p.envoye) / p.total : 0} color="green" />
          <Progress.Section value={p.total ? (100 * p.rebond) / p.total : 0} color="orange" />
          <Progress.Section value={p.total ? (100 * p.echec) / p.total : 0} color="red" />
        </Progress.Root>
        <SimpleGrid cols={4} mt="md">
          <Text size="sm">
            <b>{p.envoye}</b> envoyé(s)
          </Text>
          <Text size="sm">
            <b>{p.aEnvoyer + p.enCours}</b> en attente
          </Text>
          <Text size="sm" c="orange">
            <b>{p.rebond}</b> rebond(s)
          </Text>
          <Text size="sm" c="red">
            <b>{p.echec}</b> échec(s)
          </Text>
        </SimpleGrid>
        {p.total > 0 && p.rebond / p.total > 0.02 && (
          <Alert color="orange" mt="md">
            Plus de 2 % de rebonds : vérifiez la qualité des adresses du fichier importé.
          </Alert>
        )}
      </Card>

      {errors.length > 0 && (
        <Card withBorder>
          <Title order={5} mb="xs">
            Adresses en erreur
          </Title>
          <Table fz="sm">
            <Table.Tbody>
              {errors.map((s, i) => (
                <Table.Tr key={i}>
                  <Table.Td>{s.email}</Table.Td>
                  <Table.Td>
                    <Badge size="sm" variant="light" color={STATUS_LABEL[s.status].color}>
                      {STATUS_LABEL[s.status].label}
                    </Badge>
                  </Table.Td>
                  <Table.Td c="dimmed">{s.error ?? ''}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
    </Stack>
  )
}
