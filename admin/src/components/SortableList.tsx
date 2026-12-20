import { ReactNode } from 'react';
import { DndContext, DragEndEvent, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HolderOutlined } from '@ant-design/icons';
import './sortable-list.css';

function SortableRow({ id, label, disabled, children }: { id: string; label: string; disabled: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  return <div ref={setNodeRef} data-sort-id={id} className={`sort-row ${isDragging ? 'sort-row--dragging' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <button type="button" ref={setActivatorNodeRef} className="sort-handle" aria-label={`拖动${label}`} disabled={disabled} {...attributes} {...listeners}><HolderOutlined /></button>
    <div className="sort-row__body">{children}</div>
  </div>;
}

export default function SortableList<T extends { id: string }>({ items, onChange, renderItem, label, disabled = false }: {
  items: T[]; onChange: (items: T[]) => void; renderItem: (item: T, index: number) => ReactNode; label: (item: T) => string; disabled?: boolean;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (disabled || !over || active.id === over.id) return;
    const from = items.findIndex(item => item.id === active.id), to = items.findIndex(item => item.id === over.id);
    if (from >= 0 && to >= 0) onChange(arrayMove(items, from, to));
  };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
    <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
      <div className="sort-list">{items.map((item, index) => <SortableRow key={item.id} id={item.id} label={label(item)} disabled={disabled}>{renderItem(item, index)}</SortableRow>)}</div>
    </SortableContext>
  </DndContext>;
}
