class CreateFolio < ActiveRecord::Migration[8.1]
  def change
    create_table :users do |t|
      t.string :name, null: false
      t.string :role, null: false
      t.check_constraint "role IN ('clerk', 'manager')", name: "users_role"
    end

    create_table :clients do |t|
      t.string :name, null: false, index: {unique: true}
      t.string :contact, null: false
    end

    create_table :estimates do |t|
      t.integer :number, null: false, index: {unique: true}
      t.references :client, null: false, foreign_key: true
      t.references :clerk, null: false, foreign_key: {to_table: :users}
      t.string :title, null: false
      t.date :valid_until
      t.text :notes
      t.decimal :tax_rate, precision: 5, scale: 3, null: false, default: 0
      t.string :status, null: false, default: "draft", index: true
      t.integer :revision, null: false, default: 0
      t.bigint :subtotal_cents, null: false, default: 0
      t.bigint :tax_cents, null: false, default: 0
      t.bigint :total_cents, null: false, default: 0
      t.timestamps
      t.check_constraint "status IN ('draft', 'sent', 'approved', 'declined')", name: "estimates_status"
    end

    create_table :lines do |t|
      t.references :estimate, null: false, foreign_key: true
      t.integer :position, null: false
      t.text :description, null: false
      t.decimal :quantity, precision: 10, scale: 2, null: false
      t.decimal :unit_price, precision: 10, scale: 4, null: false
      t.bigint :amount_cents, null: false
    end

    create_table :events do |t|
      t.references :estimate, null: false, foreign_key: true
      t.references :user, null: false, foreign_key: true
      t.string :action, null: false
      t.text :note
      t.bigint :total_cents, null: false
      t.datetime :created_at, null: false
    end

    # Work in progress. The payload holds what was typed, valid or not, until
    # the clerk files it as an estimate.
    create_table :worksheets do |t|
      t.references :user, null: false, foreign_key: true
      t.references :estimate, foreign_key: true
      t.integer :base_revision
      t.json :payload, null: false, default: {}
      t.integer :edition, null: false, default: 0
      t.datetime :closed_at
      t.timestamps
    end
    add_index :worksheets, %i[user_id estimate_id], unique: true, where: "closed_at IS NULL AND estimate_id IS NOT NULL"
  end
end
