import { ActionIcon, Badge, Button, Card, Group, List, Modal, SimpleGrid, Stack, Text, TextInput, Textarea, Title, Tooltip } from '@mantine/core'
import { IconCheck, IconEdit, IconPlus, IconShieldCheck, IconTrash, IconX } from '@tabler/icons-react'
import { useCallback, useEffect, useState } from 'react'
import type { DomainCheck, Entity } from '@shared/types'
import { api } from '../api'
import { attempt } from '../util'

type Draft = Omit<Entity, 'id'> & { id?: number }
const EMPTY: Draft = { name: '', mailbox: '', senderName: '', footer: '' }

export function Entities() {
  const [list, setList] = useState<Entity[]>([])
  const [edit, setEdit] = useState<Draft | null>(null)
  const [checks, setChecks] = useState<Record<number, DomainCheck | 'loading'>>({})

  const load = useCallback(async () => setList(await api['entities:list']()), [])
  useEffect(() => void load(), [load])

  const save = async () => {
    if (!edit) return
    const r = await attempt(() => api['entities:save'](edit))
    if (r) {
      setEdit(null)
      void load()
    }
  }

  const check = async (id: number) => {
    setChecks((c) => ({ ...c, [id]: 'loading' }))
    const r = await attempt(() => api['entities:checkDomain'](id))
    setChecks((c) => {
      const n = { ...c }
      if (r) n[id] = r
      else delete n[id]
      return n
    })
  }

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Entités expéditrices</Title>
          <Text c="dimmed" size="sm">
            Chaque entité envoie, par Outlook, depuis votre adresse ou depuis une boîte partagée que vous utilisez
            déjà dans Outlook (ex. vie scolaire, CDI, association sportive).
          </Text>
        </div>
        <Button leftSection={<IconPlus size={18} />} onClick={() => setEdit({ ...EMPTY })}>
          Nouvelle entité
        </Button>
      </Group>

      {list.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Aucune entité. Créez-en une avec votre propre adresse, ou avec celle d'une boîte partagée depuis laquelle vous
          savez déjà envoyer dans Outlook.
        </Text>
      )}

      <SimpleGrid cols={2}>
        {list.map((e) => {
          const c = checks[e.id]
          return (
            <Card key={e.id} withBorder>
              <Group justify="space-between" align="flex-start">
                <div>
                  <Text fw={600}>{e.name}</Text>
                  <Text size="sm" c="dimmed">
                    {e.senderName || e.name} &lt;{e.mailbox}&gt;
                  </Text>
                </div>
                <Group gap={4}>
                  <Tooltip label="Modifier">
                    <ActionIcon variant="subtle" onClick={() => setEdit({ ...e })}>
                      <IconEdit size={16} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Supprimer">
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={async () => {
                        await attempt(() => api['entities:remove'](e.id))
                        void load()
                      }}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Group>
              {e.footer && (
                <Text size="xs" c="dimmed" mt="xs" style={{ whiteSpace: 'pre-line' }}>
                  {e.footer}
                </Text>
              )}
              <Button
                mt="md"
                size="xs"
                variant="light"
                leftSection={<IconShieldCheck size={14} />}
                loading={c === 'loading'}
                onClick={() => check(e.id)}
              >
                Vérifier la délivrabilité du domaine
              </Button>
              {c && c !== 'loading' && (
                <List mt="sm" spacing={4} size="sm" center>
                  {(['spf', 'dkim', 'dmarc'] as const).map((k) => (
                    <List.Item
                      key={k}
                      icon={
                        c[k].ok ? <IconCheck size={16} color="green" /> : <IconX size={16} color="red" />
                      }
                    >
                      <Badge size="xs" variant="outline" mr={6}>
                        {k.toUpperCase()}
                      </Badge>
                      {c[k].detail}
                    </List.Item>
                  ))}
                </List>
              )}
            </Card>
          )
        })}
      </SimpleGrid>

      <Modal opened={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? "Modifier l'entité" : 'Nouvelle entité'} size="lg">
        {edit && (
          <Stack>
            <TextInput
              label="Nom de l'entité"
              placeholder="Vie scolaire"
              withAsterisk
              value={edit.name}
              onChange={(ev) => setEdit({ ...edit, name: ev.currentTarget.value })}
            />
            <TextInput
              label="Adresse de la boîte partagée"
              placeholder="vie-scolaire@mon-etablissement.fr"
              withAsterisk
              value={edit.mailbox}
              onChange={(ev) => setEdit({ ...edit, mailbox: ev.currentTarget.value })}
            />
            <TextInput
              label="Nom affiché comme expéditeur"
              placeholder="Vie scolaire – Lycée …"
              value={edit.senderName}
              onChange={(ev) => setEdit({ ...edit, senderName: ev.currentTarget.value })}
            />
            <Textarea
              label="Pied de page"
              description="Adresse de l'établissement, téléphone, mentions. Le lien de désinscription est ajouté automatiquement."
              autosize
              minRows={3}
              value={edit.footer}
              onChange={(ev) => setEdit({ ...edit, footer: ev.currentTarget.value })}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setEdit(null)}>
                Annuler
              </Button>
              <Button onClick={save}>Enregistrer</Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  )
}
