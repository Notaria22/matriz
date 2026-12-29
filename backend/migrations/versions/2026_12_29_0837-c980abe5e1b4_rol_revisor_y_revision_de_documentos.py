"""rol revisor y revision de documentos

Revision ID: c980abe5e1b4
Revises: a5e156faab77
Create Date: 2026-12-29 08:37:48.944010

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

# revision identifiers, used by Alembic.
revision: str = 'c980abe5e1b4'
down_revision: Union[str, Sequence[str], None] = 'a5e156faab77'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('documents', sa.Column('estado_revision', sa.String(length=20), server_default='aprobado', nullable=False))
    op.add_column('documents', sa.Column('revisado_por', sa.Integer(), nullable=True))
    op.add_column('documents', sa.Column('revisado_en', sa.DateTime(timezone=True), nullable=True))
    op.add_column('documents', sa.Column('observaciones_revision', sa.Text(), nullable=True))
    op.create_index(op.f('ix_documents_estado_revision'), 'documents', ['estado_revision'], unique=False)
    op.create_foreign_key('fk_documents_revisado_por', 'documents', 'system_users', ['revisado_por'], ['id'], ondelete='SET NULL')
    op.add_column('minutes', sa.Column('estado_revision', sa.String(length=20), server_default='aprobado', nullable=False))
    op.add_column('minutes', sa.Column('revisado_por', sa.Integer(), nullable=True))
    op.add_column('minutes', sa.Column('revisado_en', sa.DateTime(timezone=True), nullable=True))
    op.add_column('minutes', sa.Column('observaciones_revision', sa.Text(), nullable=True))
    op.create_index(op.f('ix_minutes_estado_revision'), 'minutes', ['estado_revision'], unique=False)
    op.create_foreign_key('fk_minutes_revisado_por', 'minutes', 'system_users', ['revisado_por'], ['id'], ondelete='SET NULL')
    op.alter_column('system_users', 'rol',
               existing_type=mysql.ENUM('admin', 'notaria', 'lexdata', 'colaborador'),
               type_=sa.Enum('admin', 'notaria', 'lexdata', 'colaborador', 'revisor', name='user_role'),
               existing_nullable=False)


def downgrade() -> None:
    """Downgrade schema."""
    # Los revisores no existen en la versión anterior: quedan como notaría y desactivados.
    op.execute("UPDATE system_users SET rol = 'notaria', activo = 0 WHERE rol = 'revisor'")
    op.alter_column('system_users', 'rol',
               existing_type=sa.Enum('admin', 'notaria', 'lexdata', 'colaborador', 'revisor', name='user_role'),
               type_=mysql.ENUM('admin', 'notaria', 'lexdata', 'colaborador'),
               existing_nullable=False)
    op.drop_constraint('fk_minutes_revisado_por', 'minutes', type_='foreignkey')
    op.drop_index(op.f('ix_minutes_estado_revision'), table_name='minutes')
    op.drop_column('minutes', 'observaciones_revision')
    op.drop_column('minutes', 'revisado_en')
    op.drop_column('minutes', 'revisado_por')
    op.drop_column('minutes', 'estado_revision')
    op.drop_constraint('fk_documents_revisado_por', 'documents', type_='foreignkey')
    op.drop_index(op.f('ix_documents_estado_revision'), table_name='documents')
    op.drop_column('documents', 'observaciones_revision')
    op.drop_column('documents', 'revisado_en')
    op.drop_column('documents', 'revisado_por')
    op.drop_column('documents', 'estado_revision')
    # ### end Alembic commands ###