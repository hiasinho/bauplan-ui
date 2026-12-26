# frozen_string_literal: true

# A member of staff who signs in to the desk. Managers also run the catalogue.
class Operator < ApplicationRecord
  has_secure_password

  has_many :loans, dependent: :restrict_with_error
  has_many :repairs, dependent: :restrict_with_error

  normalizes :name, with: ->(name) { name.strip }
  normalizes :email, with: ->(email) { email.strip.downcase }

  validates :name, presence: true
  validates :email, presence: true
  validates :email, format: {with: URI::MailTo::EMAIL_REGEXP}, uniqueness: {case_sensitive: false}, allow_blank: true
  validates :password, length: {minimum: 10}, allow_nil: true
end
