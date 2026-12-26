class CreateToolroom < ActiveRecord::Migration[8.1]
  def change
    create_table :operators do |t|
      t.string :name, null: false
      t.string :email, null: false
      t.string :password_digest, null: false
      t.boolean :manager, null: false, default: false
      t.timestamps
      t.index "lower(email)", unique: true, name: "index_operators_on_lower_email"
    end

    create_table :members do |t|
      t.string :name, null: false
      t.string :email, null: false
      t.string :phone
      t.text :notes
      t.boolean :suspended, null: false, default: false
      t.timestamps
      t.index "lower(email)", unique: true, name: "index_members_on_lower_email"
      t.index :name
    end

    create_table :tools do |t|
      t.string :code, null: false
      t.string :name, null: false
      t.string :category, null: false
      t.text :notes
      t.boolean :retired, null: false, default: false
      t.timestamps
      t.index "lower(code)", unique: true, name: "index_tools_on_lower_code"
      t.index :name
    end

    create_table :loans do |t|
      t.references :tool, null: false, foreign_key: true
      t.references :member, null: false, foreign_key: true
      t.references :operator, null: false, foreign_key: true
      t.date :checked_out_on, null: false
      t.date :due_on, null: false
      t.date :returned_on
      t.text :return_note
      t.timestamps
      t.index :tool_id, unique: true, where: "returned_on IS NULL", name: "index_loans_on_open_tool"
      t.index :due_on, where: "returned_on IS NULL", name: "index_loans_on_open_due_on"
      t.check_constraint "due_on >= checked_out_on", name: "loans_due_after_checkout"
      t.check_constraint "returned_on IS NULL OR returned_on >= checked_out_on", name: "loans_returned_after_checkout"
    end

    create_table :repairs do |t|
      t.references :tool, null: false, foreign_key: true
      t.references :operator, null: false, foreign_key: true
      t.text :issue, null: false
      t.date :opened_on, null: false
      t.date :completed_on
      t.text :resolution
      t.timestamps
      t.index :tool_id, unique: true, where: "completed_on IS NULL", name: "index_repairs_on_open_tool"
      t.check_constraint "completed_on IS NULL OR completed_on >= opened_on", name: "repairs_completed_after_opening"
    end
  end
end
