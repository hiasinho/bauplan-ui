class CreateRelayRoster < ActiveRecord::Migration[8.1]
  def change
    create_table :staffers do |t|
      t.string :slug, null: false, index: { unique: true }
      t.string :name, null: false
      t.string :role, null: false
    end

    create_table :shifts do |t|
      t.string :slug, null: false, index: { unique: true }
      t.string :programme, null: false
      t.string :format, null: false
      t.string :studio, null: false
      t.boolean :broadcast, null: false, default: true
      t.datetime :starts_at, null: false, index: true
      t.datetime :ends_at, null: false
      t.references :staffer, null: false, foreign_key: true
      t.check_constraint "ends_at > starts_at", name: "shifts_positive_duration"
    end

    create_table :offers do |t|
      t.references :shift, null: false, foreign_key: true
      t.references :offered_by, null: false, foreign_key: { to_table: :staffers }
      t.references :claimed_by, foreign_key: { to_table: :staffers }
      t.text :note, null: false
      t.string :status, null: false, default: "open"
      t.datetime :closed_at
      t.timestamps
      t.index :shift_id, unique: true, where: "status = 'open'", name: "one_open_offer_per_shift"
      t.check_constraint "status IN ('open', 'claimed', 'withdrawn')", name: "offer_status"
      t.check_constraint "claimed_by_id IS NULL OR claimed_by_id != offered_by_id", name: "offer_not_self_claimed"
      t.check_constraint "(status = 'claimed' AND claimed_by_id IS NOT NULL AND closed_at IS NOT NULL) OR (status = 'withdrawn' AND claimed_by_id IS NULL AND closed_at IS NOT NULL) OR (status = 'open' AND claimed_by_id IS NULL AND closed_at IS NULL)", name: "offer_close_state"
    end

    create_table :roster_gates do |t|
      t.integer :revision, null: false, default: 0
    end
    reversible do |dir|
      dir.up { execute "INSERT INTO roster_gates (id, revision) VALUES (1, 0)" }
    end
  end
end
