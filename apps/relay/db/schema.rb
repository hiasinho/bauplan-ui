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

ActiveRecord::Schema[8.1].define(version: 2026_12_28_000000) do
  create_table "offers", force: :cascade do |t|
    t.integer "shift_id", null: false
    t.integer "offered_by_id", null: false
    t.integer "claimed_by_id"
    t.text "note", null: false
    t.string "status", default: "open", null: false
    t.datetime "closed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["claimed_by_id"], name: "index_offers_on_claimed_by_id"
    t.index ["offered_by_id"], name: "index_offers_on_offered_by_id"
    t.index ["shift_id"], name: "index_offers_on_shift_id"
    t.index ["shift_id"], name: "one_open_offer_per_shift", unique: true, where: "status = 'open'"
    t.check_constraint "(status = 'claimed' AND claimed_by_id IS NOT NULL AND closed_at IS NOT NULL) OR (status = 'withdrawn' AND claimed_by_id IS NULL AND closed_at IS NOT NULL) OR (status = 'open' AND claimed_by_id IS NULL AND closed_at IS NULL)", name: "offer_close_state"
    t.check_constraint "claimed_by_id IS NULL OR claimed_by_id != offered_by_id", name: "offer_not_self_claimed"
    t.check_constraint "status IN ('open', 'claimed', 'withdrawn')", name: "offer_status"
  end

  create_table "roster_gates", force: :cascade do |t|
    t.integer "revision", default: 0, null: false
  end

  create_table "shifts", force: :cascade do |t|
    t.string "slug", null: false
    t.string "programme", null: false
    t.string "format", null: false
    t.string "studio", null: false
    t.boolean "broadcast", default: true, null: false
    t.datetime "starts_at", null: false
    t.datetime "ends_at", null: false
    t.integer "staffer_id", null: false
    t.index ["slug"], name: "index_shifts_on_slug", unique: true
    t.index ["staffer_id"], name: "index_shifts_on_staffer_id"
    t.index ["starts_at"], name: "index_shifts_on_starts_at"
    t.check_constraint "ends_at > starts_at", name: "shifts_positive_duration"
  end

  create_table "staffers", force: :cascade do |t|
    t.string "slug", null: false
    t.string "name", null: false
    t.string "role", null: false
    t.index ["slug"], name: "index_staffers_on_slug", unique: true
  end

  add_foreign_key "offers", "shifts"
  add_foreign_key "offers", "staffers", column: "claimed_by_id"
  add_foreign_key "offers", "staffers", column: "offered_by_id"
  add_foreign_key "shifts", "staffers"
end
