class User < ApplicationRecord
  has_many :worksheets

  def clerk? = role == "clerk"
  def manager? = role == "manager"
  def title = manager? ? "Shop manager" : "Estimating clerk"
end
