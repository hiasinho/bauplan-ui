# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_28_090000) do
  create_table "clients", force: :cascade do |t|
    t.string "name", null: false
    t.string "contact", null: false
    t.index ["name"], name: "index_clients_on_name", unique: true
  end

  create_table "estimates", force: :cascade do |t|
    t.integer "number", null: false
    t.integer "client_id", null: false
    t.integer "clerk_id", null: false
    t.string "title", null: false
    t.date "valid_until"
    t.text "notes"
    t.decimal "tax_rate", precision: 5, scale: 3, default: "0.0", null: false
    t.string "status", default: "draft", null: false
    t.integer "revision", default: 0, null: false
    t.bigint "subtotal_cents", default: 0, null: false
    t.bigint "tax_cents", default: 0, null: false
    t.bigint "total_cents", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["clerk_id"], name: "index_estimates_on_clerk_id"
    t.index ["client_id"], name: "index_estimates_on_client_id"
    t.index ["number"], name: "index_estimates_on_number", unique: true
    t.index ["status"], name: "index_estimates_on_status"
    t.check_constraint "status IN ('draft', 'sent', 'approved', 'declined')", name: "estimates_status"
  end

  create_table "events", force: :cascade do |t|
    t.integer "estimate_id", null: false
    t.integer "user_id", null: false
    t.string "action", null: false
    t.text "note"
    t.bigint "total_cents", null: false
    t.datetime "created_at", null: false
    t.index ["estimate_id"], name: "index_events_on_estimate_id"
    t.index ["user_id"], name: "index_events_on_user_id"
  end

  create_table "lines", force: :cascade do |t|
    t.integer "estimate_id", null: false
    t.integer "position", null: false
    t.text "description", null: false
    t.decimal "quantity", precision: 10, scale: 2, null: false
    t.decimal "unit_price", precision: 10, scale: 4, null: false
    t.bigint "amount_cents", null: false
    t.index ["estimate_id"], name: "index_lines_on_estimate_id"
  end

  create_table "users", force: :cascade do |t|
    t.string "name", null: false
    t.string "role", null: false
    t.check_constraint "role IN ('clerk', 'manager')", name: "users_role"
  end

  create_table "worksheets", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "estimate_id"
    t.integer "base_revision"
    t.json "payload", default: {}, null: false
    t.integer "edition", default: 0, null: false
    t.datetime "closed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["estimate_id"], name: "index_worksheets_on_estimate_id"
    t.index ["user_id", "estimate_id"], name: "index_worksheets_on_user_id_and_estimate_id", unique: true, where: "closed_at IS NULL AND estimate_id IS NOT NULL"
    t.index ["user_id"], name: "index_worksheets_on_user_id"
  end

  add_foreign_key "estimates", "clients"
  add_foreign_key "estimates", "users", column: "clerk_id"
  add_foreign_key "events", "estimates"
  add_foreign_key "events", "users"
  add_foreign_key "lines", "estimates"
  add_foreign_key "worksheets", "estimates"
  add_foreign_key "worksheets", "users"
end
