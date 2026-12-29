"""datos del protocolo y borrador de la redaccion con IA

Revision ID: 6a5baeb004c8
Revises: c980abe5e1b4
Create Date: 2026-12-29 09:53:00.490321

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '6a5baeb004c8'
down_revision: Union[str, Sequence[str], None] = 'c980abe5e1b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('tramites_ia', sa.Column('datos_protocolo', sa.JSON(), nullable=True))
    op.add_column('tramites_ia', sa.Column('estado_redaccion', sa.String(length=20), nullable=True))
    op.add_column('tramites_ia', sa.Column('borrador', sa.JSON(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('tramites_ia', 'borrador')
    op.drop_column('tramites_ia', 'estado_redaccion')
    op.drop_column('tramites_ia', 'datos_protocolo')
