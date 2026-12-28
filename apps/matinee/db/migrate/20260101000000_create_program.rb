class CreateProgram < ActiveRecord::Migration[8.1]
  def change
    create_table :screenings do |t|
      t.string :film, null: false
      t.datetime :starts_at, null: false, index: { unique: true }
      t.integer :price, null: false
    end

    create_table :bookings do |t|
      t.references :screening, null: false, foreign_key: true
      t.string :owner, null: false, index: true
      t.string :name, null: false
      t.string :email, null: false
      t.json :seats, null: false
      t.datetime :reserved_at
      t.integer :lock_version, default: 0, null: false
      t.timestamps
    end

    create_table :admissions do |t|
      t.references :booking, null: false, foreign_key: true
      t.references :screening, null: false, foreign_key: true, index: false
      t.string :seat, null: false
      t.index %i[screening_id seat], unique: true
    end
  end
end
